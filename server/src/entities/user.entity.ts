import type { WorkspaceAuthentication } from '@modules/mcp-oauth/protocol';
import { PersonalAccessTokenScope } from '@modules/external-apis/constants';
import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  CreateDateColumn,
  UpdateDateColumn,
  BeforeInsert,
  BeforeUpdate,
  OneToMany,
  BaseEntity,
  ManyToMany,
  JoinTable,
  OneToOne,
  JoinColumn,
  ManyToOne,
} from 'typeorm';
import { App } from './app.entity';
import { GroupPermission } from './group_permission.entity';
import * as bcrypt from 'bcrypt';
import { OrganizationUser } from './organization_user.entity';
import { File } from './file.entity';
import { Organization } from './organization.entity';
import { UserDetails } from './user_details.entity';
import { GroupUsers } from './group_users.entity';
import { UserGroupPermission } from './user_group_permission.entity';
import { GroupPermissions } from './group_permissions.entity';
import { OnboardingDetails } from './onboarding_details.entity';
import { OnboardingStatus } from '@modules/onboarding/constants';
import { AiConversation } from './ai_conversation.entity';
import { AiResponseVote } from './ai_response_vote.entity';
import { USER_ROLE } from '@modules/group-permissions/constants';
import { PageUser } from './page_users.entity';
import { QueryUser } from './query_users.entity';
import { ComponentUser } from './component_users.entity';

@Entity({ name: 'users' })
export class User extends BaseEntity {
  @BeforeInsert()
  @BeforeUpdate()
  hashPassword(): void {
    if (this.password) {
      this.password = bcrypt.hashSync(this.password, 10);
    }
  }

  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'first_name' })
  firstName: string;

  @Column({ name: 'last_name' })
  lastName: string;

  @Column()
  email: string;

  @Column({ name: 'phone_number' })
  phoneNumber: string;

  @Column({
    type: 'enum',
    enumName: 'status',
    name: 'status',
    enum: ['invited', 'verified', 'active', 'archived'],
    default: 'invited',
  })
  status: string;

  @Column({
    type: 'enum',
    enumName: 'source',
    name: 'source',
    enum: ['signup', 'invite', 'google', 'git', 'ldap', 'saml', 'workspace_signup'],
    default: 'invite',
  })
  source: string;

  @Column({
    type: 'enum',
    enumName: 'onboarding_status',
    name: 'onboarding_status',
    enum: OnboardingStatus,
    default: OnboardingStatus.NOT_STARTED,
  })
  onboardingStatus: OnboardingStatus;

  @Column({
    type: 'enum',
    enumName: 'user_type',
    name: 'user_type',
    enum: ['instance', 'workspace'],
    default: 'workspace',
  })
  userType: string;

  @Column({ name: 'avatar_id', nullable: true, default: null })
  avatarId?: string;

  @Column({ name: 'invitation_token' })
  invitationToken: string;

  @Column({ name: 'invitation_token_expiry', type: 'timestamptz', nullable: true, default: null })
  invitationTokenExpiry: Date | null;

  @Column({ name: 'forgot_password_token' })
  forgotPasswordToken: string;

  @Column({ name: 'forgot_password_token_expiry', type: 'timestamptz', nullable: true, default: null })
  forgotPasswordTokenExpiry: Date;

  @Column({ name: 'password_expiry', type: 'timestamptz', nullable: true, default: null })
  passwordExpiry: Date;

  @Column({ name: 'expired_password_token', nullable: true, default: null })
  expiredPasswordToken: string;

  @Column({ name: 'expired_password_token_expiry', type: 'timestamptz', nullable: true })
  expiredPasswordTokenExpiry: Date | null;

  @Column({ name: 'password_digest' })
  password: string;

  @Column({ name: 'organization_id' })
  defaultOrganizationId: string;

  @Column({ name: 'company_name' })
  companyName: string;

  @Column({ name: 'role' })
  role: string;

  @Column({ name: 'company_size' })
  companySize: string;

  // Cloud only: workspace limit for this user. Null = MAX_CLOUD_WORKSPACES_PER_USER.
  @Column({ name: 'workspace_limit', type: 'integer', nullable: true, default: null })
  workspaceLimit: number | null;

  // Cloud only: when the account used its one trial. Null = never claimed.
  @Column({ name: 'trial_claimed_at', type: 'timestamptz', nullable: true, default: null })
  trialClaimedAt: Date | null;

  @Column({ name: 'auto_activated', default: false })
  autoActivated: boolean;

  @Column({ name: 'password_retry_count' })
  passwordRetryCount: number;

  @Column({ name: 'password_locked_until', type: 'timestamptz', nullable: true })
  passwordLockedUntil: Date | null;

  @Column({ name: 'mfa_enabled', default: false })
  mfaEnabled: boolean;

  @Column({ name: 'mfa_setup_completed_at', type: 'timestamptz', nullable: true })
  mfaSetupCompletedAt: Date | null;

  @Column({ name: 'ai_build_notifications_enabled', default: true })
  aiBuildNotificationsEnabled: boolean;

  @CreateDateColumn({ default: () => 'now()', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ default: () => 'now()', name: 'updated_at' })
  updatedAt: Date;

  @OneToMany(() => OrganizationUser, (organizationUser) => organizationUser.user, { eager: true })
  organizationUsers: OrganizationUser[];

  @ManyToOne(() => Organization, (organization) => organization.id)
  @JoinColumn({ name: 'organization_id' })
  organization: Organization;

  @JoinColumn({ name: 'avatar_id' })
  @OneToOne(() => File, {
    nullable: true,
  })
  avatar?: File;

  //Depreciated
  @ManyToMany(() => GroupPermission)
  @JoinTable({
    name: 'user_group_permissions',
    joinColumn: {
      name: 'user_id',
    },
    inverseJoinColumn: {
      name: 'group_permission_id',
    },
  })
  groupPermissions: GroupPermission[];

  @ManyToMany(() => GroupPermissions)
  @JoinTable({
    name: 'group_users',
    joinColumn: {
      name: 'user_id',
    },
    inverseJoinColumn: {
      name: 'group_id',
    },
  })
  userPermissions: GroupPermissions[];

  @OneToMany(() => GroupUsers, (groupUsers) => groupUsers.user, { onDelete: 'CASCADE' })
  userGroups: GroupUsers[];

  //Depreciated
  @OneToMany(() => UserGroupPermission, (userGroupPermission) => userGroupPermission.user, { onDelete: 'CASCADE' })
  userGroupPermissions: UserGroupPermission[];

  @OneToMany(() => App, (app) => app.user)
  apps: App[];

  @OneToMany(() => UserDetails, (userDetails) => userDetails.user)
  userDetails: UserDetails[];

  @OneToOne(() => OnboardingDetails, (onboardingDetails) => onboardingDetails.user, { lazy: true })
  onboardingDetails: Promise<OnboardingDetails>;

  @OneToMany(() => AiConversation, (aiConversation) => aiConversation.user, { onDelete: 'CASCADE' })
  aiConversations: AiConversation[];

  @OneToMany(() => AiResponseVote, (aiResponseVote) => aiResponseVote.user, { onDelete: 'CASCADE' })
  aiResponseVotes: AiResponseVote[];

  @OneToMany(() => PageUser, (pageUser) => pageUser.user)
  pageUsers: PageUser[];

  @OneToMany(() => QueryUser, (queryUser) => queryUser.user)
  queryUsers: QueryUser[];

  @OneToMany(() => ComponentUser, (componentUser) => componentUser.user)
  componentUsers: ComponentUser[];

  organizationId: string;
  // Active Git branch for the request, resolved once in the JWT strategy from the
  // `branch_id` query param (falls back to the org's default branch). Mirrors how
  // organizationId is resolved per-request from the tj-workspace-id header.
  branchId?: string;
  // True only when branchId came from an explicit `branch_id` query param / `x-branch-id`
  // header; false when resolved via a fallback tier. A last-active-branch pointer write must
  // skip when this is true.
  branchIdExplicit?: boolean;
  invitedOrganizationId: string;
  organizationIds?: Array<string>;
  isPasswordLogin: boolean;
  isSSOLogin: boolean;
  /** Workspace whose own identity provider signed this session in. */
  ssoOrganizationId?: string;
  ssoType?: string;
  sessionId: string;
  roleGroup: USER_ROLE;
  workspaceAuthentication?: WorkspaceAuthentication;
  oauthGrantId?: string;
  oauthClientId?: string;
  oauthScopes?: string[];
  oauthAppId?: string;
  tjApiSource?: string;
  // The app an AI builder session was minted for (its aiAppId claim).
  aiAppId?: string;
  // Session provenance, mirrored from the JWT. Session kinds: personal-access-tokens/AGENTS.md.
  isPATLogin?: boolean;
  patScope?: PersonalAccessTokenScope;
  patAppId?: string;
}
