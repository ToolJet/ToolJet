import { dropNewContainerDefaults, tableConfig } from '@tooljet/widget-definitions';
import { buildComponentMetaDefinition } from '@/_helpers/appUtils';

// A Table saved before the Show record count toggle has no showRecordCount, so its count keeps following pagination.
// The new Table default must not be merged into it on load (frontend page clone and server app load share the helper).
describe('saved Table without showRecordCount', () => {
  const savedTable = () => ({
    table1: {
      component: {
        component: 'Table',
        name: 'table1',
        definition: { properties: { enablePagination: { value: '{{false}}' } } },
      },
      layouts: {},
    },
  });

  it('stays without it after buildComponentMetaDefinition merges the widget defaults', () => {
    const { properties } = buildComponentMetaDefinition(savedTable()).table1.component.definition;
    expect(properties.showRecordCount).toBeUndefined();
    expect(properties.enablePagination).toEqual({ value: '{{false}}' });
  });

  it('is in the property list (Inspector toggle) and in the new-Table defaults', () => {
    expect(tableConfig.properties).toHaveProperty('showRecordCount');
    expect(tableConfig.definition.properties.showRecordCount).toEqual({ value: '{{true}}' });
  });

  it('keeps a saved value', () => {
    const merged = { showRecordCount: { value: '{{false}}' } };
    expect(dropNewContainerDefaults('Table', merged, merged)).toEqual(merged);
  });
});
