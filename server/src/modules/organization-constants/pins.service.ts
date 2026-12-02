import { BadRequestException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { EntityManager, In } from 'typeorm';
import { OrganizationConstant } from '@entities/organization_constants.entity';
import { dbTransactionWrap } from '@helpers/database.helper';
import { findDefaultBranch } from '@modules/git-sync-configs/util.service';
import { ConstantSortKey } from './helpers/constants-list';
import { planPinInsert } from './helpers/pin-order';
import { CreatePinsDto, ReorderPinsDto } from './dto/v2/pins.dto';
import { OrganizationConstantType } from './constants';

interface PinnedKeyRow {
  id: string;
  name: string;
  updated_at: Date | null;
}

const toSortKey = (row: PinnedKeyRow): ConstantSortKey => ({
  id: row.id,
  name: row.name,
  lastModifiedAt: row.updated_at,
});

// The user's pins of one type in this workspace, in pin order.
const PINS_OF_TYPE = `SELECT c.id, c.constant_name AS name, c.updated_at FROM pinned_items p
  JOIN organization_constants c ON c.id = p.constant_id
  WHERE p.user_id = $1 AND p.branch_id = $2 AND c.organization_id = $3 AND c.type = $4
  ORDER BY p.position, p.id`;

// Rewrites positions 0..n-1 in the order given; also inserts ids that are not pinned yet. Positions are only
// compared among pins of one kind, so the other kinds sharing the table are unaffected.
const WRITE_ORDER = `INSERT INTO pinned_items (user_id, branch_id, constant_id, position)
  SELECT $1, $2, r.id, r.ord - 1 FROM unnest($3::uuid[]) WITH ORDINALITY AS r(id, ord)
  ON CONFLICT (user_id, branch_id, constant_id) DO UPDATE SET position = EXCLUDED.position`;

@Injectable()
export class ConstantPinsService {
  async pin(userId: string, organizationId: string, dto: CreatePinsDto): Promise<void> {
    await dbTransactionWrap(async (manager: EntityManager) => {
      // Ids from another workspace or another type are dropped, not rejected.
      const incoming = await manager.find(OrganizationConstant, {
        where: { id: In(dto.constant_ids), organizationId, type: dto.type },
        select: { id: true, constantName: true, updatedAt: true },
      });
      if (incoming.length === 0) return;
      await this.lockPins(manager, userId, dto.type);
      const branchId = await this.defaultBranchId(manager, organizationId);
      const existing: PinnedKeyRow[] = await manager.query(PINS_OF_TYPE, [userId, branchId, organizationId, dto.type]);
      const order = planPinInsert(
        existing.map(toSortKey),
        incoming.map((c) => ({ id: c.id, name: c.constantName, lastModifiedAt: c.updatedAt })),
        dto.sort
      );
      await manager.query(WRITE_ORDER, [userId, branchId, order]);
    });
  }

  async reorder(userId: string, organizationId: string, dto: ReorderPinsDto): Promise<void> {
    await dbTransactionWrap(async (manager: EntityManager) => {
      await this.lockPins(manager, userId, dto.type);
      const branchId = await this.defaultBranchId(manager, organizationId);
      const current: PinnedKeyRow[] = await manager.query(PINS_OF_TYPE, [userId, branchId, organizationId, dto.type]);
      const currentIds = current.map((pin) => pin.id);
      if (dto.constant_ids.some((id) => !currentIds.includes(id))) {
        throw new BadRequestException('Pinned items changed; refetch and retry');
      }
      // The list pages, so the client may send only the pins it loaded. Those keep the slots they hold and swap
      // order among themselves; pins on other pages stay where they are.
      const requested = new Set(dto.constant_ids);
      let next = 0;
      const order = currentIds.map((id) => (requested.has(id) ? dto.constant_ids[next++] : id));
      await manager.query(WRITE_ORDER, [userId, branchId, order]);
    });
  }

  async unpin(userId: string, organizationId: string, constantId: string): Promise<void> {
    await dbTransactionWrap(async (manager: EntityManager) => {
      const [constant]: { type: OrganizationConstantType }[] = await manager.query(
        `SELECT type FROM organization_constants WHERE id = $1 AND organization_id = $2`,
        [constantId, organizationId]
      );
      if (!constant) return;
      // Under the lock pin and reorder hold, so a delete cannot commit between their read and their write.
      await this.lockPins(manager, userId, constant.type);
      await manager.query(`DELETE FROM pinned_items WHERE user_id = $1 AND constant_id = $2`, [userId, constantId]);
    });
  }

  // Constants have no branches, so their pins live on the workspace's default branch. It is missing only
  // mid-upgrade, when the default branch row is not committed yet.
  private async defaultBranchId(manager: EntityManager, organizationId: string): Promise<string> {
    const branch = await findDefaultBranch(manager, organizationId);
    if (!branch?.id) throw new ServiceUnavailableException('Workspace default branch is not ready; retry shortly');
    return branch.id;
  }

  // Two tabs pinning at once would each compute positions from the same snapshot; this serialises them.
  private async lockPins(manager: EntityManager, userId: string, type: OrganizationConstantType): Promise<void> {
    await manager.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`pinned_constants:${userId}:${type}`]);
  }
}
