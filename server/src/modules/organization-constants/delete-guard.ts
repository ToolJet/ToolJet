import { BadRequestException } from '@nestjs/common';
import { OrganizationConstant } from '@entities/organization_constants.entity';
import { referencePrefix } from './helpers/constant-references';
import { OrganizationConstantRepository } from './repository';

// A delete or rename affects the whole workspace, so the guard reads the dependents lookup at `scope=all`: it
// refuses exactly when that lookup lists someone. Stubs are never listed, so a constant only a stub uses can go.

const NAME_LIMIT = 5;
const BULK_CONSTANT_LIMIT = 5;

type ConstantRef = Pick<OrganizationConstant, 'id' | 'constantName' | 'type'>;

export interface BlockedConstant {
  id: string;
  name: string;
  names: string[];
  total: number;
}

// The requested constants that something references. One count scan for all of them; names only for the first few blocked ones.
export async function findBlockedConstants(
  repository: OrganizationConstantRepository,
  organizationId: string,
  constants: ConstantRef[]
): Promise<BlockedConstant[]> {
  const keyed = constants.flatMap((constant) => {
    const prefix = referencePrefix(constant.type);
    return prefix ? [{ constant, prefix }] : [];
  });
  if (!keyed.length) return [];

  const scope = await repository.findUsageScope(organizationId, { allBranches: true });
  if (!scope) throw new Error('Usage scope not found');
  const counts = await repository.countDependents(scope);
  const used = keyed.filter(({ constant, prefix }) => (counts.get(`${prefix}:${constant.constantName}`) ?? 0) > 0);

  // The message names at most BULK_CONSTANT_LIMIT constants, so only those get a names scan; the rest are known blocked
  // from the count scan alone.
  return Promise.all(
    used.map(async ({ constant, prefix }, index) => {
      const total = counts.get(`${prefix}:${constant.constantName}`) ?? 0;
      const found =
        index < BULK_CONSTANT_LIMIT
          ? await repository.findDependents(scope, { prefix, name: constant.constantName }, {}, NAME_LIMIT, 0)
          : null;
      return {
        id: constant.id,
        name: constant.constantName,
        names: found ? found.rows.map((row) => row.name ?? 'Unnamed') : [],
        total,
      };
    })
  );
}

const more = (shown: number, total: number) => (total > shown ? `and ${total - shown} more` : null);

// Refuses a single-constant delete or rename (400) naming up to five dependents.
export async function assertConstantUnused(
  repository: OrganizationConstantRepository,
  organizationId: string,
  constant: ConstantRef,
  action: 'delete' | 'rename' = 'delete'
): Promise<void> {
  const [blocked] = await findBlockedConstants(repository, organizationId, [constant]);
  if (!blocked) return;
  const lines = [...blocked.names, more(blocked.names.length, blocked.total)].filter(Boolean);
  throw new BadRequestException(`Cannot ${action} this constant.\nUsed by:\n${lines.join('\n')}`);
}

// Refuses a bulk delete (400) when any constant is in use: the body lists every blocked id, and the message up to five
// constants with up to five dependents each. `requestedIds` keep the caller's spelling in `blocked_ids`.
export async function assertConstantsUnused(
  repository: OrganizationConstantRepository,
  organizationId: string,
  constants: ConstantRef[],
  requestedIds: string[]
): Promise<void> {
  const blocked = await findBlockedConstants(repository, organizationId, constants);
  if (!blocked.length) return;
  const blockedIds = new Set(blocked.map((b) => b.id));
  const lines = blocked.slice(0, BULK_CONSTANT_LIMIT).map((b) => {
    const rest = more(b.names.length, b.total);
    return `${b.name}: ${[...b.names, rest].filter(Boolean).join(', ')}`;
  });
  const restConstants = more(lines.length, blocked.length);
  throw new BadRequestException({
    statusCode: 400,
    error: 'Bad Request',
    message: ['Cannot delete these constants.', ...lines, restConstants].filter(Boolean).join('\n'),
    blocked_ids: requestedIds.filter((id) => blockedIds.has(id.toLowerCase())),
  });
}
