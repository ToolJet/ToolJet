import useStore from '@/AppBuilder/_stores/store';
import { componentDefinition, seedApp } from '@/test/app-builder/seed';
import { buildFieldContext } from '../../fieldContext';

test('separates other-page components and classifies query code and query binding fields', () => {
  seedApp({});
  const store = useStore.getState();
  store.setPages([
    {
      id: 'first',
      name: 'Page 1',
      handle: 'first',
      components: { button: componentDefinition('button', 'button1', 'Button') },
    },
    {
      id: 'second',
      name: 'Page 2',
      handle: 'second',
      components: { modal: componentDefinition('modal', 'modal1', 'ModalV2') },
    },
  ]);
  store.setCurrentPageId('first');
  store.setComponentNameIdMapping();
  store.dataQuery.setQueries([
    { id: 'q', name: 'getOrders', kind: 'runjs', options: { parameters: [{ name: 'city' }] } },
  ]);
  store.setQueryMapping();
  store.setJsLibraryRegistry({ customLibrary: {} });

  const field = buildFieldContext({ mode: 'binding', componentId: 'button', fieldKey: 'text' });
  expect(field.surface).toBe('property_field');
  expect(field.componentIdByName('button1')).toBe('button');
  expect(field.pageOfComponent('modal1')).toBe('Page 2');
  expect(field.isKnownId('components', 'missing')).toBe(false);
  const query = buildFieldContext({ mode: 'code', lang: 'javascript', queryId: 'q' });
  expect(query).toMatchObject({ rootKind: 'runjs', surface: 'js_editor', values: { parameters: { city: undefined } } });
  expect(query.roots.has('customLibrary')).toBe(true);
  expect(buildFieldContext({ mode: 'binding', queryId: 'q' }).roots.has('secrets')).toBe(true);

  useStore.setState((state) => ({ queryLibrary: { ...state.queryLibrary, isLibraryMode: true } }));
  const library = buildFieldContext({ mode: 'binding', queryManager: true });
  expect(library).toMatchObject({ rootKind: 'libraryQuery', surface: 'query_field' });
  expect(library.roots.has('input')).toBe(true);
  expect(library.roots.has('components')).toBe(false);
  expect(buildFieldContext({ mode: 'code', lang: 'javascript', queryId: 'q' }).rootKind).toBe('libraryQuery');
  expect(buildFieldContext({ mode: 'binding', componentId: 'button' }).rootKind).toBe('binding');
  useStore.setState((state) => ({ queryLibrary: { ...state.queryLibrary, isLibraryMode: false } }));
});
