import { WORKFLOW_TRIGGER_TYPE } from '@modules/workflows/types';
export enum FEATURE_KEY {
  GET_STATUS = 'GET_STATUS',
  GET_WORKSPACE_SUMMARY = 'GET_WORKSPACE_SUMMARY',
  GET_WORKSPACE_ACTIVE_USERS = 'GET_WORKSPACE_ACTIVE_USERS',
  GET_WORKSPACE_APPS = 'GET_WORKSPACE_APPS',
  GET_APP_SUMMARY = 'GET_APP_SUMMARY',
  GET_APP_ACTIVE_USERS = 'GET_APP_ACTIVE_USERS',
  GET_APP_USERS = 'GET_APP_USERS',
  GET_WORKFLOWS_SUMMARY = 'GET_WORKFLOWS_SUMMARY',
  GET_WORKFLOWS_RUNS = 'GET_WORKFLOWS_RUNS',
  GET_WORKFLOWS_LIST = 'GET_WORKFLOWS_LIST',
  GET_WORKFLOW_SUMMARY = 'GET_WORKFLOW_SUMMARY',
  GET_WORKFLOW_RUNS = 'GET_WORKFLOW_RUNS',
}

/** Nest event emitted by AppsService when a logged-in user opens a released app. */
export const APP_OPENED_EVENT = 'app-usage.app-opened';

/** BullMQ queue that carries usage events from the request path to the analytics worker. */
export const APP_USAGE_QUEUE = 'app-usage-analytics';

export const TIME_GRAINS = ['day', 'week', 'month'] as const;
export type TimeGrain = (typeof TIME_GRAINS)[number];

/** Default longest range a client may ask for. App ranges never exceed it: daily app rows are kept 13 months. */
export const MAX_RANGE_DAYS = 400;

/** Longest preset on the page; a lower limit would make the default view fail. */
export const MIN_RANGE_DAYS = 90;

/** Longest range of an analytics request (ANALYTICS_MAX_RANGE_DAYS); an invalid or too-low value falls back to the default. */
export function maxRangeDays(): number {
  const value = Number(process.env.ANALYTICS_MAX_RANGE_DAYS);
  return Number.isInteger(value) && value >= MIN_RANGE_DAYS ? value : MAX_RANGE_DAYS;
}

/** Triggers that are real use. `manual` (editor test runs) and `workflow` (child runs) are left out. */
export const COUNTED_RUN_TRIGGERS = [
  WORKFLOW_TRIGGER_TYPE.WEBHOOK,
  WORKFLOW_TRIGGER_TYPE.SCHEDULE,
  WORKFLOW_TRIGGER_TYPE.APP,
  WORKFLOW_TRIGGER_TYPE.UNKNOWN,
] as const;
export type CountedRunTrigger = (typeof COUNTED_RUN_TRIGGERS)[number];

/** Whole months of daily rows kept (monthly partitions older than this are dropped). */
export const DAILY_RETENTION_MONTHS = 13;

/** Days of daily rows kept for a workspace whose plan lacks usage analytics, so an upgrade starts with some history. */
export const UNLICENSED_RETENTION_DAYS = 60;

export const APP_TAGS = ['public'] as const;
export type AppTag = (typeof APP_TAGS)[number];
