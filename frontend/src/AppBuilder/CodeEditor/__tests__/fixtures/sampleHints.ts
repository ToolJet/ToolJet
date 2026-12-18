type CompletionHints = {
  appHints: { hint: string; type: string }[];
  jsHints: Record<string, { type: string; methods: string[] }>;
};

export const SAMPLE_HINTS: CompletionHints = {
  appHints: [
    { hint: 'components.button1', type: 'Object' },
    { hint: 'components.button1.buttonText', type: 'String' },
    { hint: 'components.button1.setText', type: 'Function' },
    { hint: 'components.transactions1', type: 'Object' },
    { hint: 'components.transactions1.value', type: 'String' },
    { hint: 'components.table1', type: 'Object' },
    { hint: 'components.table1.data', type: 'Array' },
    { hint: 'components.table1.selectedRow.address.city', type: 'String' },
    { hint: 'queries.getOrders', type: 'Object' },
    { hint: 'queries.getOrders.data', type: 'Array' },
    { hint: 'queries.getOrders.run()', type: 'Function' },
    { hint: 'variables.count', type: 'Number' },
    { hint: 'page.handle', type: 'String' },
    { hint: 'globals.currentUser.email', type: 'String' },
    { hint: 'constants.API_URL', type: 'String' },
    { hint: 'actions.showAlert', type: 'Function' },
  ],
  jsHints: {
    array: { type: 'Array', methods: ['map', 'filter'] },
    string: { type: 'String', methods: ['toUpperCase'] },
  },
};

export const SAMPLE_WORKFLOW_HINTS: CompletionHints = {
  appHints: [
    { hint: 'queries.fetchTickets', type: 'Object' },
    { hint: 'queries.fetchTickets.data', type: 'Array' },
  ],
  jsHints: SAMPLE_HINTS.jsHints,
};
