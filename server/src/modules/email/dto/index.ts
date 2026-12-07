export interface SendWelcomeEmailPayload {
  to: string;
  name: string;
  invitationtoken: string;
  organizationInvitationToken?: string;
  organizationId?: string;
  organizationName?: string;
  sender?: string;
  redirectTo?: string;
  invitationTokenExpiry?: Date | null;
}

export interface SendOrganizationUserWelcomeEmailPayload {
  to: string;
  name: string;
  sender: string | null;
  invitationtoken: string;
  organizationName: string;
  organizationId: string;
  redirectTo?: string;
  invitationTokenExpiry?: Date | null;
}

export interface SendPasswordResetEmailPayload {
  to: string;
  token: string;
  firstName?: string;
  organizationId: string;
  redirectTo?: string;
  orgSlug?: string;
  forgotPasswordTokenExpiry?: Date | null;
}

export interface SendPasswordExpiredResetEmailPayload {
  to: string;
  token: string;
  firstName?: string;
  organizationId: string;
  redirectTo?: string;
  orgSlug?: string;
}

export interface SendEmailOtpPayload {
  name: string;
  otp: string;
  email: string;
}

export interface SendCommentMentionEmailPayload {
  to: string;
  name: string;
  actorName: string;
  /** The comment as plain text, mention tokens turned into names. */
  note: string;
  appName: string;
  appSlug: string;
  workspaceSlug: string;
  organizationId: string;
  threadId: string;
}

export interface SendAppBuildCompletedEmailPayload {
  to: string;
  name: string;
  appName: string;
  /** The editor URL segment for the app. It accepts the app ID or a slug. */
  appSlug: string;
  /** Organization slug, falling back to the organization id — both resolve as the workspace segment. */
  workspaceSlug: string;
  organizationId: string;
}

// A step on a version review that someone should hear about: they were asked to review,
// mentioned, or their review was decided on or released.
export interface SendVersionReviewEmailPayload {
  to: string;
  name: string;
  actorName: string;
  reason:
    | 'review_requested'
    | 'mentioned'
    | 'approved'
    | 'changes_requested'
    | 'released'
    | 'overridden'
    | 'rereview_requested'
    | 'approvals_reset'
    | 'approvals_reset_commit'
    | 'approvals_reset_pull'
    | 'merged_unapproved';
  /** The comment, note or reason with mentions written as @Name; null when there is none. */
  note: string | null;
  appName: string;
  appSlug: string;
  workspaceSlug: string;
  organizationId: string;
  reviewId: string;
  reviewTitle: string;
  versionName: string;
  /** The git branch the reviewed version is on; the link opens the app there. Absent off git. */
  branchName?: string | null;
  /** What the git provider calls a pull request; GitLab says merge request. Absent means pull request. */
  requestNoun?: 'pull request' | 'merge request';
}

export interface SendUserBannedEmailPayload {
  to: string;
  name: string;
}

export interface SendWorkspaceBannedEmailPayload {
  to: string;
  adminName: string;
  workspaceName: string;
}

export interface SendWorkflowApprovalEmailPayload {
  to: string[];
  organizationId: string;
  workflowName: string;
  nodeName: string;
  description: string;
  reminder: boolean;
}
