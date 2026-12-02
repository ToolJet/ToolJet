import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

// Per-user pin of a Workspace Constant or Secret. The constant belongs to one workspace, so the pin needs no
// organization_id; deleting the constant or the user cascades the pin. Position is relative within a type.
@Entity({ name: 'pinned_constants' })
export class PinnedConstant {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @Column({ name: 'organization_constant_id', type: 'uuid' })
  organizationConstantId: string;

  @Column({ type: 'int' })
  position: number;

  @CreateDateColumn({ name: 'pinned_at', default: () => 'now()' })
  pinnedAt: Date;
}
