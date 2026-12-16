import { waitFor } from '@testing-library/react';
import useStore from '@/AppBuilder/_stores/store';
import { AppBuilderTestSession, defineAppBuilderScenario, seedApp, componentDefinition } from '@/test/app-builder';

// A move into a container is saved through the batch route. When the server refuses the new parent —
// another tab deleted the container (PARENT_NOT_IN_VERSION), or the move would form a loop
// (PARENT_CYCLE_DETECTED) — the canvas puts the component back under its old parent, at its old position,
// so it matches what the server kept.
const BATCH_URL = 'http://localhost:3000/api/v2/apps/:appId/versions/:versionId/components/batch';

const scenarioRefusing = (code) =>
  defineAppBuilderScenario({
    id: `rejected-move-revert-${code}`,
    name: `A move the server refuses with ${code} is reverted on the canvas`,
    primarySeam: 'store',
    surface: 'app-editor',
    edition: 'ce',
    environment: 'development',
    layout: 'desktop',
    version: 'draft',
    transferPath: 'not-applicable',
    access: 'authenticated',
    capabilities: {
      network: [
        {
          method: 'put',
          url: BATCH_URL,
          status: 400,
          json: { statusCode: 400, message: 'The move was refused', code },
        },
      ],
    },
  });

const store = () => useStore.getState();
const component = (id) => store().modules.canvas.pages[0].components[id];

describe('a component move the server refuses', () => {
  let session;
  afterEach(() => session?.teardown?.());

  test.each(['PARENT_NOT_IN_VERSION', 'PARENT_CYCLE_DETECTED'])(
    '[MOVE-REVERT-001] %s puts the component back under its old parent, at its old position',
    async (code) => {
      // Break this catches: a refusal the client does not recognise, leaving the canvas showing a parent and
      // position the server never saved.
      session = new AppBuilderTestSession({ scenario: scenarioRefusing(code) });
      seedApp({
        ctr1: componentDefinition('ctr1', 'container1', 'Container', {}),
        btn1: componentDefinition('btn1', 'button1', 'Button', {}),
      });
      const before = { ...component('btn1').layouts.desktop };

      await session.store.act(
        'setComponentLayout',
        { btn1: { top: 90, left: 3, width: 6, height: 40 } },
        'ctr1',
        'canvas',
        {
          updateParent: true,
        }
      );

      await waitFor(() => expect(component('btn1').component.parent ?? null).toBeNull());
      expect(component('btn1').component.parent ?? null).toBeNull();
      expect(component('btn1').layouts.desktop).toMatchObject(before);
    }
  );
});
