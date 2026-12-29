// The onMessage query event: offered for live queries only, dispatched by the store, listed with the query's handlers.
import useStore from '@/AppBuilder/_stores/store';
import { mockDataQueryAsComponent } from '@/AppBuilder/QueryManager/constants';
import { getQueryOwnEvents } from '@/AppBuilder/_utils/entityUsage/queryUsage';

describe('query event metadata', () => {
  it('offers onMessage only for streaming queries', () => {
    expect(Object.keys(mockDataQueryAsComponent([], { streaming: true }).componentMeta.events)).toEqual([
      'onDataQuerySuccess',
      'onDataQueryFailure',
      'onMessage',
    ]);
    expect(Object.keys(mockDataQueryAsComponent([]).componentMeta.events)).toEqual([
      'onDataQuerySuccess',
      'onDataQueryFailure',
    ]);
  });
});

describe('onMessage handlers', () => {
  const events = [{ sourceId: 'q1', event: { eventId: 'onMessage', actionId: 'show-alert' } }];

  it("run when the store fires the query's onMessage event", async () => {
    const executeActionsForEventId = jest.fn(() => Promise.resolve());
    useStore.setState({ eventsSlice: { ...useStore.getState().eventsSlice, executeActionsForEventId } });

    await useStore.getState().eventsSlice.onEvent('onMessage', events, {}, 'view', 'canvas');

    expect(executeActionsForEventId).toHaveBeenCalledWith('onMessage', events, 'view', {}, 'canvas');
  });

  it("are listed among the query's own handlers", () => {
    const state = { eventsSlice: { module: { canvas: { events } } } };

    expect(getQueryOwnEvents(state, 'q1').onMessage.map((entry) => entry.details[0].eventId)).toEqual(['onMessage']);
  });
});
