/**
 * @jest-environment node
 */
import {
  isEditableEnvironment,
  isEnvironmentLocked,
  getEditableEnvironment,
  getEnabledEnvironments,
  getFirstEnabledEnvironment,
  getListedEnvironments,
  getWorkingEnvironment,
  getVersionEnvironment,
  getRestrictedEnvironment,
} from '../environmentAccess';

const unlicensed = [
  { id: 'dev', name: 'development', priority: 1, enabled: false, allow_edit: false },
  { id: 'stg', name: 'staging', priority: 2, enabled: false, allow_edit: false },
  { id: 'prod', name: 'production', priority: 3, enabled: true, allow_edit: true, is_default: true },
];

const stagingFirst = [
  { id: 'prod', name: 'production', priority: 3, enabled: true, allowEdit: false, isDefault: true },
  { id: 'dev', name: 'development', priority: 1, enabled: false, allowEdit: false },
  { id: 'stg', name: 'staging', priority: 2, enabled: true, allowEdit: true },
];

describe('environment state helpers', () => {
  it('editable env is the one the API marks allowEdit, in either key casing', () => {
    expect(getEditableEnvironment(unlicensed)?.id).toBe('prod');
    expect(getEditableEnvironment(stagingFirst)?.id).toBe('stg');
    expect(isEditableEnvironment({ priority: 1, name: 'development', enabled: true })).toBe(false);
  });

  it('no env is editable when the API marks none', () => {
    expect(getEditableEnvironment(unlicensed.map((env) => ({ ...env, allow_edit: false })))).toBeUndefined();
  });

  it('locked means not enabled, whatever the priority or name', () => {
    expect(unlicensed.map(isEnvironmentLocked)).toEqual([true, true, false]);
    expect(stagingFirst.map(isEnvironmentLocked)).toEqual([false, true, false]);
  });

  it('enabled envs come in priority order', () => {
    expect(getEnabledEnvironments(stagingFirst).map((env) => env.id)).toEqual(['stg', 'prod']);
    expect(getFirstEnabledEnvironment(stagingFirst)?.id).toBe('stg');
    expect(getFirstEnabledEnvironment(unlicensed)?.id).toBe('prod');
  });

  it('working env is the editable one, else the first enabled one', () => {
    expect(getWorkingEnvironment(unlicensed)?.id).toBe('prod');
    const editingOff = stagingFirst.map((env) => ({ ...env, allowEdit: false }));
    expect(getWorkingEnvironment(editingOff)?.id).toBe('stg');
  });

  it('licensed lists enabled envs only; unlicensed lists all three', () => {
    expect(getListedEnvironments(stagingFirst, true).map((env) => env.id)).toEqual(['prod', 'stg']);
    expect(getListedEnvironments(unlicensed, false).map((env) => env.id)).toEqual(['dev', 'stg', 'prod']);
  });

  it('version env is its own env when that env is locked, else the selected env', () => {
    const production = unlicensed[2];
    expect(getVersionEnvironment(unlicensed, { current_environment_id: 'stg' }, production)?.id).toBe('stg');
    expect(getVersionEnvironment(unlicensed, { currentEnvironmentId: 'prod' }, production)?.id).toBe('prod');
    expect(getVersionEnvironment(stagingFirst, { current_environment_id: 'prod' }, stagingFirst[2])?.id).toBe('stg');
    expect(getVersionEnvironment(unlicensed, undefined, production)?.id).toBe('prod');
  });

  it('restricted env is the env a version is shown under when it is not the working env', () => {
    const production = unlicensed[2];
    expect(getRestrictedEnvironment(unlicensed, { current_environment_id: 'stg' }, production)?.id).toBe('stg');
    expect(getRestrictedEnvironment(unlicensed, { current_environment_id: 'prod' }, production)).toBeUndefined();
    expect(
      getRestrictedEnvironment(unlicensed, { current_environment_id: 'stg', versionType: 'branch' }, production)
    ).toBeUndefined();
  });
});
