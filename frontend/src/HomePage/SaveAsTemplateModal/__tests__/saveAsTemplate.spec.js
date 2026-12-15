import { buildSavePayload, manageableTemplates, pickDefaultVersionId, versionLabel } from '../saveAsTemplate';

describe('pickDefaultVersionId', () => {
  const versions = [
    { id: 'v1', name: 'v1' },
    { id: 'v2', name: 'v2', isReleased: true },
    { id: 'v3', name: 'v3' },
  ];

  it('prefers the version open in the editor', () => {
    expect(pickDefaultVersionId([...versions.slice(0, 2), { id: 'v3', isCurrentEditingVersion: true }])).toBe('v3');
  });

  it('then the released version', () => {
    expect(pickDefaultVersionId(versions)).toBe('v2');
  });

  it('falls back to the app’s current version, then to the latest', () => {
    const unreleased = versions.map(({ isReleased: _released, ...rest }) => rest);
    expect(pickDefaultVersionId(unreleased, 'v1')).toBe('v1');
    expect(pickDefaultVersionId(unreleased)).toBe('v3');
  });

  it('returns undefined for an empty list', () => {
    expect(pickDefaultVersionId([])).toBeUndefined();
  });
});

describe('versionLabel', () => {
  it('prefers the display name', () => {
    expect(versionLabel({ displayName: 'Release 1', name: 'v1' })).toBe('Release 1');
    expect(versionLabel({ name: 'v1' })).toBe('v1');
  });
});

describe('manageableTemplates', () => {
  it('keeps only templates the caller can update', () => {
    const rows = [
      { id: 'a', can_manage: true },
      { id: 'b', can_manage: false },
    ];
    expect(manageableTemplates(rows).map((r) => r.id)).toEqual(['a']);
  });
});

describe('buildSavePayload', () => {
  const base = {
    appId: 'app-1',
    versionId: 'v1',
    name: ' Sales ',
    description: ' ',
    includeTjdb: true,
    visibility: 'workspace',
  };

  it('sends an empty description when an update clears it, so the server drops the old text', () => {
    const payload = buildSavePayload({ ...base, mode: 'update', description: '  ' });

    expect(payload.description).toBe('');
  });

  it('trims text and omits an empty description when saving a new template', () => {
    expect(buildSavePayload({ ...base, mode: 'new' })).toEqual({
      app_id: 'app-1',
      version_id: 'v1',
      name: 'Sales',
      visibility: 'workspace',
      include_tjdb_schema: true,
    });
  });

  it('sends no visibility when updating, because it is fixed after creation', () => {
    const payload = buildSavePayload({ ...base, mode: 'update', description: 'Weekly' });

    expect(payload).toEqual({
      app_id: 'app-1',
      version_id: 'v1',
      name: 'Sales',
      description: 'Weekly',
      include_tjdb_schema: true,
    });
  });
});
