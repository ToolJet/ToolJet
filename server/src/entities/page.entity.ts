import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  OneToMany,
  JoinColumn,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';
import { AppVersion } from './app_version.entity';

/** A page variable declared in the App Builder Variables panel. `value` is static text or a {{ }} expression. */
/** A declared page variable. The page's `variables` map is keyed by variable name. */
export interface PageVariableDefinition {
  value: string;
  fxActive: boolean;
}
import { Component } from './component.entity';
import { PagePermission } from './page_permissions.entity';

export enum PageOpenIn {
  NEW_TAB = 'new_tab',
  SAME_TAB = 'same_tab',
}

export enum PageType {
  DEFAULT = 'default',
  GROUP = 'group',
  URL = 'url',
  APP = 'app',
  CUSTOM = 'custom',
  ALL_APPS = 'all_apps',
  DYNAMIC = 'dynamic',
}

@Entity({ name: 'pages' })
export class Page {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  name: string;

  @Column({ name: 'page_handle' })
  handle: string;

  @Column()
  index: number;

  @Column()
  disabled: boolean;

  @Column('jsonb', { name: 'hidden' })
  hidden;

  @Column()
  icon: string;

  @CreateDateColumn({ default: () => 'now()', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ default: () => 'now()', name: 'updated_at' })
  updatedAt: Date;

  @Column({ name: 'auto_compute_layout' })
  autoComputeLayout: boolean;

  @Column({ name: 'app_version_id' })
  appVersionId: string;

  @Column({ name: 'page_group_index' })
  pageGroupIndex: number;

  @Column({ name: 'page_group_id' })
  pageGroupId: string;

  @Column({ name: 'is_page_group', default: false })
  isPageGroup: boolean;

  @Column({ name: 'url', type: 'varchar', nullable: true })
  url: string | null;

  @Column({
    type: 'enum',
    enum: PageOpenIn,
    name: 'open_in',
    default: PageOpenIn.SAME_TAB,
  })
  openIn: PageOpenIn;

  @Column({
    type: 'enum',
    enum: PageType,
    name: 'type',
    default: PageType.DEFAULT,
  })
  type: PageType;

  @Column('jsonb', { name: 'page_header', nullable: true })
  pageHeader;

  @Column('jsonb', { name: 'page_footer', nullable: true })
  pageFooter;

  /** Page variables declared in the Variables panel, keyed by variable name. */
  @Column('jsonb', { name: 'variables', nullable: true })
  variables: Record<string, PageVariableDefinition> | null;

  // Deprecated: use targetCorelationId instead
  @Column({ name: 'app_id', type: 'varchar', nullable: true }) // Assuming appId is a varchar/string
  appId: string | null;

  // Co relation id for the target tooljet app when page type is 'app'
  @Column({ name: 'target_corelation_id', type: 'uuid', nullable: true })
  targetCorelationId: string | null;

  @Column({ name: 'co_relation_id', nullable: true })
  co_relation_id: string;

  // Only read for type 'all_apps': group the generated app links under their folders.
  @Column({ name: 'group_by_folder', type: 'boolean', default: false })
  groupByFolder: boolean;

  // Only read for type 'dynamic': the nav entries, as JSON or a {{ }} expression, saved as written.
  // An array (API/MCP clients) is saved as its JSON text; on every write path, edits included.
  @Column({
    name: 'items',
    type: 'text',
    nullable: true,
    transformer: {
      to: (value: unknown) => (Array.isArray(value) ? JSON.stringify(value) : value),
      from: (value) => value,
    },
  })
  items: string | null;

  @ManyToOne(() => AppVersion, (appVersion) => appVersion.pages)
  @JoinColumn({ name: 'app_version_id' })
  appVersion: AppVersion;

  @OneToMany(() => Component, (component) => component.page)
  components: Component[];

  @OneToMany(() => PagePermission, (permission) => permission.page)
  permissions: PagePermission[];
}
