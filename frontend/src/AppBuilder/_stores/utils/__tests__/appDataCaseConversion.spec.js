import { convertAllKeysToSnakeCase } from '../appDataCaseConversion';

describe('convertAllKeysToSnakeCase', () => {
  // Preview, released and public apps sweep the app payload; the theme definition must reach the store as stored.
  it('keeps the app theme as stored', () => {
    const theme = {
      id: 't1',
      isShipped: false,
      definition: {
        appBackground: { surface: { light: '#FFF7ED' } },
        systemStatus: { error: { light: '#B91C1C' } },
        borderRadius: { large: 20, card: 12 },
        onSolid: { light: '#000000' },
      },
    };

    const out = convertAllKeysToSnakeCase({ editingVersion: { globalSettings: { theme } } });

    expect(out.editing_version.global_settings.theme).toEqual(theme);
  });
});
