import { BadRequestException, Injectable } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { User } from '@entities/user.entity';
import { dbTransactionWrap } from '@helpers/database.helper';
import { DashboardService } from './dashboard.service';
import { insertSortedPins, lockPinScope } from '@modules/apps/dashboard/sorted-pins';
import { assertSortAllowed } from '@modules/apps/dashboard/sort';
import { dashboardCtes, PinKind, visibleIdsQuery } from './queries';
import { BulkUnpinDto, CreatePinsDto, PinRefDto, ReorderPinsDto, UnpinParamsDto } from './dto/pins.dto';

// Column whitelist — the only identifier interpolated into pin SQL.
const PIN_COLUMN: Record<PinKind, 'app_id' | 'folder_id'> = { app: 'app_id', folder: 'folder_id' };

const PINS_OF_TYPE = `SELECT p.id, p.app_id, p.folder_id, p.position FROM pinned_items p
  LEFT JOIN apps a ON a.id = p.app_id
  LEFT JOIN folders f ON f.id = p.folder_id
  WHERE p.user_id = $1 AND p.branch_id = $2
    AND COALESCE(a.type::text, f.type::text) = $3
  ORDER BY p.position, p.id`;

export interface CurrentPin {
  id: string;
  app_id: string | null;
  folder_id: string | null;
  position: number;
}

const pinKey = (kind: PinKind, id: string) => `${kind}:${id}`;

// Null = set mismatch.
export function planReorder(
  current: CurrentPin[],
  requested: PinRefDto[]
): { ids: string[]; positions: number[] } | null {
  const byKey = new Map(
    current.map((pin) => [pin.app_id ? pinKey('app', pin.app_id) : pinKey('folder', pin.folder_id), pin])
  );
  const keys = requested.map((ref) => pinKey(ref.resource_type, ref.resource_id));
  if (keys.length !== byKey.size || new Set(keys).size !== keys.length || keys.some((key) => !byKey.has(key)))
    return null;
  const positions = current.map((pin) => pin.position).sort((a, b) => a - b);
  return { ids: keys.map((key) => byKey.get(key).id), positions };
}

@Injectable()
export class PinsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly dashboardService: DashboardService
  ) {}

  async pin(user: User, dto: CreatePinsDto): Promise<void> {
    const branchId = await this.dashboardService.resolveBranchId(user, dto.branch_id);
    const scopes = await this.dashboardService.pinScopes(user, dto.resource_type, dto.resource_ids, branchId);
    const { sort } = dto;
    if (sort) {
      for (const scope of scopes) assertSortAllowed(sort, scope.releasedOnly);
      return dbTransactionWrap(async (manager: EntityManager) => {
        for (const scope of scopes)
          await insertSortedPins(
            manager,
            scope,
            (p) => dashboardCtes(scope, p),
            'apps',
            PIN_COLUMN[dto.resource_type],
            dto.resource_ids,
            sort
          );
      });
    }
    const visible = new Set<string>();
    for (const scope of scopes) {
      const pinIds: Record<PinKind, string[]> = { app: [], folder: [] };
      pinIds[dto.resource_type] = dto.resource_ids;
      const query = visibleIdsQuery(scope, pinIds);
      const rows: { id: string }[] = await this.dataSource.query(query.sql, query.params);
      for (const row of rows) visible.add(row.id);
    }
    const ids = dto.resource_ids.filter((id) => visible.has(id));
    if (ids.length === 0) return;
    // ponytail: MAX+1 without a lock; concurrent pins may tie on position (ties break by resource id).
    // Conflicting (already-pinned) rows leave a gap in positions; only relative order matters.
    await this.dataSource.query(
      `INSERT INTO pinned_items (user_id, branch_id, ${PIN_COLUMN[dto.resource_type]}, position)
       SELECT $1, $2, r.id,
              (SELECT COALESCE(MAX(position), -1) FROM pinned_items WHERE user_id = $1 AND branch_id = $2) + r.ord
       FROM unnest($3::uuid[]) WITH ORDINALITY AS r(id, ord)
       ON CONFLICT DO NOTHING`,
      [user.id, branchId, ids]
    );
  }

  async unpin(user: User, params: UnpinParamsDto, branchId?: string): Promise<void> {
    const resolved = await this.dashboardService.resolveBranchId(user, branchId);
    await this.dataSource.query(
      `DELETE FROM pinned_items WHERE user_id = $1 AND branch_id = $2 AND ${PIN_COLUMN[params.resource_type]} = $3`,
      [user.id, resolved, params.resource_id]
    );
  }

  // Idempotent: ids that are not pinned are ignored. No visibility check: removing your own pin never exposes anything.
  async bulkUnpin(user: User, dto: BulkUnpinDto): Promise<void> {
    if (dto.all === true) {
      if (dto.resource_ids) throw new BadRequestException('Send either resource_ids or all, not both');
      if (!dto.type) throw new BadRequestException('type is required with all');
    } else if (!dto.resource_ids?.length) {
      throw new BadRequestException('Send resource_ids, or all: true');
    }
    const branchId = await this.dashboardService.resolveBranchId(user, dto.branch_id);
    const column = PIN_COLUMN[dto.resource_type];
    if (dto.all === true) {
      const table = dto.resource_type === 'app' ? 'apps' : 'folders';
      await this.dataSource.query(
        `DELETE FROM pinned_items p USING ${table} t
         WHERE p.user_id = $1 AND p.branch_id = $2 AND p.${column} = t.id AND t.type = $3 AND t.organization_id = $4`,
        [user.id, branchId, dto.type, user.organizationId]
      );
      return;
    }
    await this.dataSource.query(
      `DELETE FROM pinned_items WHERE user_id = $1 AND branch_id = $2 AND ${column} = ANY($3::uuid[])`,
      [user.id, branchId, dto.resource_ids]
    );
  }

  // Visibility runs outside the txn to keep row locks short: pins added meanwhile keep their slot, removed ones → 400.
  async reorder(user: User, dto: ReorderPinsDto): Promise<void> {
    const branchId = await this.dashboardService.resolveBranchId(user, dto.branch_id);
    const params = [user.id, branchId, dto.type];
    const snapshot: CurrentPin[] = await this.dataSource.query(PINS_OF_TYPE, params);
    const ids = (column: 'app_id' | 'folder_id') =>
      snapshot.map((pin) => pin[column]).filter((id): id is string => !!id);
    const visible = await this.dashboardService.visibleIds(user, dto.type, branchId, {
      app: ids('app_id'),
      folder: ids('folder_id'),
    });
    await dbTransactionWrap(async (manager: EntityManager) => {
      await lockPinScope(manager, user.id, branchId);
      const current: CurrentPin[] = await manager.query(`${PINS_OF_TYPE} FOR UPDATE OF p`, params);
      const plan = planReorder(
        current.filter((pin) => visible.has(pin.app_id ?? pin.folder_id)),
        dto.items
      );
      if (!plan) throw new BadRequestException('Pinned items changed; refetch and retry');
      await manager.query(
        `UPDATE pinned_items p SET position = v.position
         FROM unnest($1::uuid[], $2::int[]) AS v(id, position) WHERE p.id = v.id`,
        [plan.ids, plan.positions]
      );
    });
  }
}
