import useStore from '@/AppBuilder/_stores/store';
import { useBuiltinPacksStore } from '@/_stores/builtinPacksStore';
import { componentDefinition, seedApp } from '@/test/app-builder/seed';
import { buildFieldContext } from '../../fieldContext';
import { signatureFor } from '../../signatures';

// Break this catches: a pack component's own actions get no hint and are flagged as unknown, because signatures read
// the static definition only.
test('adds the actions a pack manifest declares to the static ones', () => {
  seedApp({
    gauge: componentDefinition('gauge', 'gauge1', 'PackComponent', {
      pack: { value: 'charts' },
      componentName: { value: 'Gauge' },
    }),
    table: componentDefinition('table', 'table1', 'Table'),
  });
  const before = useBuiltinPacksStore.getState().manifests;
  useBuiltinPacksStore.setState({
    manifests: {
      charts: {
        components: {
          Gauge: {
            actions: [{ name: 'setLevel', displayName: 'Set level', params: [{ handle: 'level', type: 'number' }] }],
          },
        },
      },
    },
  } as never);
  try {
    const signatures = signatureFor('gauge');
    expect(signatures.setLevel).toMatchObject({ says: 'Set level', args: [{ name: 'level', type: 'number' }] });
    expect(signatures.setVisibility).toBeDefined();
    // Table publishes resetChanges at runtime without declaring it, so it has no signature to hint.
    expect(signatureFor('table').resetChanges).toBeUndefined();
    expect(signatureFor('table').setPage.args).toEqual([{ name: 'page', type: 'number', optional: true }]);
  } finally {
    useBuiltinPacksStore.setState({ manifests: before });
  }
});

// Break this catches: a REST query field is treated as a component field, so secrets are flagged and an other-page
// component is an Error; or a ListView child loses its row name.
test('classifies a REST query field and gives a ListView child its row name', () => {
  const child = componentDefinition('text', 'text1', 'Text');
  child.component.parent = 'list';
  seedApp({ list: componentDefinition('list', 'listview1', 'Listview'), text: child });
  const store = useStore.getState();
  store.dataQuery.setQueries([{ id: 'rest', name: 'rest1', kind: 'restapi', options: {}, data_source_id: null }]);
  store.setQueryMapping();
  expect(buildFieldContext({ mode: 'binding', queryId: 'rest' })).toMatchObject({
    rootKind: 'queryField',
    surface: 'query_field',
  });
  const row = buildFieldContext({ mode: 'binding', componentId: 'text', fieldKey: 'text' });
  expect(row.rowNames).toEqual(['listItem']);
  expect(row.roots.has('listItem')).toBe(true);
  expect(buildFieldContext({ mode: 'binding', componentId: 'list' }).rowNames).toEqual([]);
});
