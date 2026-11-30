import { tableConfig } from '@tooljet/widget-definitions';

// App load merges the shared config's definition defaults into saved Tables and shows its property list in the
// Inspector. New Tables get showRecordCount on drop instead (frontend NEW_WIDGET_PROPERTY_DEFAULTS).
describe('Table widget config (shared with the server): showRecordCount', () => {
  it('is in the property list, so the Inspector can render the toggle', () => {
    expect(tableConfig.properties).toHaveProperty('showRecordCount');
  });

  it('has no definition default, so saved Tables without it keep following pagination', () => {
    expect(tableConfig.definition.properties).not.toHaveProperty('showRecordCount');
  });
});
