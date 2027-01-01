import useStore from '@/AppBuilder/_stores/store';
import { seedApp } from '@/test/app-builder/seed';
import { APP_ACTION_SIGNATURES } from '../../appActionSignatures';

// Break this catches: an action the app really exposes has no signature, or one with a signature no longer exists.
test('covers every action the app exposes to scripts, except abortQuery', () => {
  seedApp({});
  const exposed = Object.keys(useStore.getState().eventsSlice.generateAppActions('query', 'edit'));
  expect(Object.keys(APP_ACTION_SIGNATURES).sort()).toEqual(exposed.filter((name) => name !== 'abortQuery').sort());
});
