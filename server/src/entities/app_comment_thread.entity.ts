import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  OneToMany,
  JoinColumn,
} from 'typeorm';
import { App } from './app.entity';
import { User } from './user.entity';
import { Organization } from './organization.entity';
import { AppComment } from './app_comment.entity';
import { ANCHOR_TYPES, THREAD_STATUSES } from '@modules/comments/constants';

export type CommentAnchorType = (typeof ANCHOR_TYPES)[number];
export type CommentThreadStatus = (typeof THREAD_STATUSES)[number];

/**
 * Code-mode anchors, tried in this order when the pin is drawn. `source` exists only when the editor had a dev
 * build loaded; `selector` is always built and is the only anchor released apps can use.
 */
export interface CodeCommentAnchors {
  /** The JSX call site, and which of the elements it rendered (list rows). */
  source?: { file: string; line: number; col: number; tag: string; index: number };
  selector: string;
}

@Entity({ name: 'app_comment_threads' })
export class AppCommentThread {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'organization_id', type: 'uuid' })
  organizationId: string;

  @Column({ name: 'app_id', type: 'uuid' })
  appId: string;

  @Column({ name: 'page_co_relation_id', type: 'uuid', nullable: true })
  pageCoRelationId: string | null;

  /** Code mode only. */
  @Column({ name: 'route', type: 'varchar', nullable: true })
  route: string | null;

  @Column({ name: 'anchor_type', type: 'varchar' })
  anchorType: CommentAnchorType;

  /** Visual builder: the component's co_relation_id, stable across versions. */
  @Column({ name: 'anchor_ref', type: 'uuid', nullable: true })
  anchorRef: string | null;

  @Column({ name: 'anchors', type: 'jsonb', nullable: true })
  anchors: CodeCommentAnchors | null;

  /** Which of the selector's matches (React Builder) when it matches several elements (list rows). */
  @Column({ name: 'anchor_index', type: 'integer', default: 0 })
  anchorIndex: number;

  /** Percentage (0-100) of the target's box. */
  @Column({ name: 'offset_x', type: 'double precision' })
  offsetX: number;

  @Column({ name: 'offset_y', type: 'double precision' })
  offsetY: number;

  @Column({ name: 'status', type: 'varchar', default: 'open' })
  status: CommentThreadStatus;

  @Column({ name: 'created_by', type: 'uuid', nullable: true })
  createdBy: string | null;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  @ManyToOne(() => Organization, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'organization_id' })
  organization: Organization;

  @ManyToOne(() => App, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'app_id' })
  app: App;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'created_by' })
  creator: User | null;

  @OneToMany(() => AppComment, (comment) => comment.thread)
  comments: AppComment[];
}
