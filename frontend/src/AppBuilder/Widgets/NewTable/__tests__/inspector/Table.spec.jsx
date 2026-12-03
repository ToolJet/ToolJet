/**
 * Table: Inspector-side scenarios of the widget's contract (ee/test/app-builder/widgets/Table/TESTING.md).
 * Named Table.spec.jsx so the contract validator maps it to the Table component type.
 */
import React from 'react';
import { render } from '@testing-library/react';
import { Table } from '@/AppBuilder/RightSideBar/Inspector/Components/Table/Table';
import { renderElement } from '@/AppBuilder/RightSideBar/Inspector/Utils';
import useTableStore from '@/AppBuilder/Widgets/NewTable/_stores/tableStore';

jest.mock('@/AppBuilder/RightSideBar/Inspector/Utils', () => ({
  // AccordionItem crashes on a bare `null` child, so the stub returns an inert element.
  renderElement: jest.fn((component, componentMeta, paramUpdated, dataQueries, param) => (
    <div data-testid={`element-${param}`} />
  )),
}));

jest.mock('@/AppBuilder/RightSideBar/Inspector/EventManager', () => ({
  EventManager: () => null,
}));

jest.mock('react-beautiful-dnd', () => ({
  DragDropContext: ({ children }) => children,
  Droppable: ({ children }) => children({ innerRef: () => {}, droppableProps: {}, placeholder: null }),
  Draggable: ({ children }) => children({ innerRef: () => {}, draggableProps: {}, dragHandleProps: {} }, {}),
}));

const COMPONENT = {
  id: 'table1',
  component: {
    name: 'table1',
    component: 'Table',
    definition: {
      properties: {},
      events: [],
      general: {},
      generalStyles: {},
      others: {},
      styles: {},
    },
    properties: {},
  },
};

const renderInspector = () =>
  render(
    <Table
      component={COMPONENT}
      componentMeta={{ properties: {}, others: {} }}
      paramUpdated={jest.fn()}
      dataQueries={[]}
      components={{}}
      currentState={{}}
      darkMode={false}
      eventsChanged={jest.fn()}
      apps={[]}
      pages={[]}
      layoutPropertyChanged={jest.fn()}
    />
  );

// The Add new row settings render as the `showAddNewRowButton` toggle's field actions (renderElement's 14th argument).
const addNewRowPickerColumns = () =>
  renderElement.mock.calls.find((args) => args[4] === 'showAddNewRowButton')?.[13]?.props?.columns;

describe('Table inspector: Add new row column picker inside a ListView row', () => {
  const DYNAMIC_COLUMN = { id: 'dyn-1', name: 'dynamicCol', key: 'dynamicCol', columnType: 'string' };
  let initialComponents;

  beforeEach(() => {
    renderElement.mockClear();
    initialComponents = useTableStore.getState().components;
  });
  afterEach(() => useTableStore.setState({ components: initialComponents }));

  test('[Table-BUG-038] lists the live (dynamic) columns, which the table stores per row as `<id>::<row>`', () => {
    // A Table inside a ListView keeps one store entry per row, never one under its bare component id.
    useTableStore.setState({
      components: { ...initialComponents, 'table1::0': { columnDetails: { columnProperties: [DYNAMIC_COLUMN] } } },
    });

    renderInspector();

    expect(addNewRowPickerColumns()).toEqual([DYNAMIC_COLUMN]);
  });
});
