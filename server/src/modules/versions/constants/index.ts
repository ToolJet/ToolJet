export enum FEATURE_KEY {
  GET = 'GET',
  DELETE = 'DELETE',
  CREATE = 'CREATE',
  GET_ONE = 'GET_ONE',
  COMPARE = 'COMPARE',
  REVIEW_APPROVE = 'REVIEW_APPROVE',
  REVIEW_OVERRIDE = 'REVIEW_OVERRIDE',
  SNAPSHOT_RESTORE = 'SNAPSHOT_RESTORE',
  UPDATE = 'UPDATE',
  UPDATE_SETTINGS = 'UPDATE_SETTINGS',
  PROMOTE = 'PROMOTE',
  CREATE_COMPONENTS = 'CREATE_COMPONENTS',
  UPDATE_COMPONENTS = 'UPDATE_COMPONENTS',
  UPDATE_COMPONENT_LAYOUT = 'UPDATE_COMPONENT_LAYOUT',
  DELETE_COMPONENTS = 'DELETE_COMPONENTS',
  CREATE_PAGES = 'CREATE_PAGES',
  CLONE_PAGES = 'CLONE_PAGES',
  CLONE_GROUP = 'CLONE_GROUP',
  UPDATE_PAGES = 'UPDATE_PAGES',
  DELETE_PAGE = 'DELETE_PAGE',
  REORDER_PAGES = 'REORDER_PAGES',
  GET_EVENTS = 'GET_EVENTS',
  CREATE_EVENT = 'CREATE_EVENT',
  UPDATE_EVENT = 'UPDATE_EVENT',
  DELETE_EVENT = 'DELETE_EVENT',
  APP_VERSION_CREATE = 'APP_VERSION_CREATE',
  APP_VERSION_DELETE = 'APP_VERSION_DELETE',
  APP_VERSION_UPDATE = 'APP_VERSION_UPDATE',
  APP_DRAFT_VERSION_CREATE = 'APP_DRAFT_VERSION_CREATE',
}

// Action types the review endpoints write to the audit log (a comment or a change of reviewers is not a decision).
export const REVIEW_AUDIT_KEYS = {
  OPENED: 'REVIEW_OPENED',
  APPROVED: 'REVIEW_APPROVED',
  CHANGES_REQUESTED: 'REVIEW_CHANGES_REQUESTED',
  DISMISSED: 'REVIEW_DISMISSED',
  REREQUESTED: 'REVIEW_REREQUESTED',
  OVERRIDE: 'REVIEW_OVERRIDE',
  CLOSED: 'REVIEW_CLOSED',
  REOPENED: 'REVIEW_REOPENED',
  // Written by git sync, not a review step: a branch's pull request merged before its review approved it.
  MERGED_WITHOUT_APPROVAL: 'REVIEW_MERGED_WITHOUT_APPROVAL',
  // Written by git sync: a new commit or a pull changed a git branch draft after it was approved.
  APPROVALS_RESET: 'REVIEW_APPROVALS_RESET',
  // Reviewers added to or removed from an open review.
  REVIEWERS_CHANGED: 'REVIEW_REVIEWERS_CHANGED',
  // Written by git sync: the branch of a review's draft was deleted, so the review is invalid.
  INVALIDATED: 'REVIEW_INVALIDATED',
} as const;

// Background version-create queue. Lives in src so module registration can reference it.
export const APP_VERSION_QUEUE = 'app-version';

export const APP_VERSION_JOBS = { CREATE_VERSION: 'version-create' } as const;
