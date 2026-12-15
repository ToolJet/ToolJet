/**
 * convertAllKeysToSnakeCase runs on every view load (preview, released app, module instances).
 * Declared app variables are keyed by their user-chosen name, so the conversion must leave
 * `globalSettings.variables` exactly as saved: renaming `querySequence` to `query_sequence` makes
 * `variables.querySequence` undefined at runtime, and `moduleCount` / `module_count` would collide.
 */
import { convertAllKeysToSnakeCase } from '../appDataCaseConversion';

const variables = {
  querySequence: { value: '{{queries.runjs1.data?.sequence ?? 0}}', fxActive: true },
  greeting: { value: 'hi', fxActive: false },
  moduleCount: { value: '4', fxActive: false },
  module_count: { value: '9', fxActive: false },
};

describe('convertAllKeysToSnakeCase and declared app variables', () => {
  it('keeps mixed-case and case-distinct variable names in a preview payload', () => {
    const result = convertAllKeysToSnakeCase({
      editingVersion: { globalSettings: { hideHeader: true, variables } },
    });

    expect(result.editing_version.global_settings.hide_header).toBe(true);
    expect(result.editing_version.global_settings.variables).toEqual(variables);
  });

  it('keeps variable names when the module endpoint already sends snake_case wrappers', () => {
    const result = convertAllKeysToSnakeCase({
      editing_version: { global_settings: { variables } },
      global_settings: { variables },
    });

    expect(result.editing_version.global_settings.variables).toEqual(variables);
    expect(result.global_settings.variables).toEqual(variables);
  });

  it('still converts keys named variables outside global settings', () => {
    expect(convertAllKeysToSnakeCase({ other: { variables: { someKey: 1 } } })).toEqual({
      other: { variables: { some_key: 1 } },
    });
  });
});

describe('convertAllKeysToSnakeCase and go-to-app link targets', () => {
  const linkedApps = {
    '0298e546-e41b-42fa-a422-fb179fe7b0ea': { slug: 'orders', currentVersionId: 'v-released' },
  };

  it('keeps the top-level linkedApps map exactly as the server sends it', () => {
    const result = convertAllKeysToSnakeCase({ linkedApps, editingVersion: { id: 'v1' } });

    expect(result.linkedApps).toEqual(linkedApps);
    expect(result.editing_version.id).toBe('v1');
  });

  it('still converts keys named linkedApps below the top level, including inside arrays', () => {
    expect(
      convertAllKeysToSnakeCase({ other: { linkedApps: { someKey: 1 } }, list: [{ linkedApps: { someKey: 1 } }] })
    ).toEqual({
      other: { linked_apps: { some_key: 1 } },
      list: [{ linked_apps: { some_key: 1 } }],
    });
  });
});
