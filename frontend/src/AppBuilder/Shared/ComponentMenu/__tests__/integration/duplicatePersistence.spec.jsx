import React from 'react';
import { screen, waitFor } from '@testing-library/react';
import { Toaster, toast } from 'react-hot-toast';
import * as Y from 'yjs';
import _useStore from '@/AppBuilder/_stores/store';
import { AppBuilderTestSession, defineAppBuilderScenario, componentDefinition, seedApp } from '@/test/app-builder';
import { copyComponents, pasteComponents } from '@/AppBuilder/AppCanvas/copyPasteWidgetsUtils';

function deferred() {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function setup(status = 200) {
  const started = deferred();
  const release = deferred();
  const session = new AppBuilderTestSession({
    scenario: defineAppBuilderScenario({
      id: 'component-menu',
      name: 'Duplicate persistence',
      primarySeam: 'rtl',
      surface: 'app-editor',
      edition: 'ce',
      environment: 'development',
      layout: 'desktop',
      version: 'draft',
      transferPath: 'not-applicable',
      access: 'authenticated',
      capabilities: {
        observers: true,
        media: { matches: false },
        network: [
          {
            method: 'put',
            url: '*/v2/apps/*/versions/*/components/batch',
            status,
            json: async () => {
              started.resolve();
              await release.promise;
              return {};
            },
          },
        ],
      },
    }),
  });
  seedApp({ c1: componentDefinition('c1', 'text1', 'Text') });
  session.render(<Toaster />);
  return { session, started, release };
}

afterEach(() => toast.remove());

// Break this catches: swallowed HTTP failure selects/reveals an unsaved duplicate or announces success early.
test.each(['menu', 'keyboard'])(
  'CMENU-13 failed %s duplicate keeps selection and reports only failure',
  async (entry) => {
    const { session, started, release } = setup(500);
    const frame = jest.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 1);
    try {
      await session.store.act('setSelectedComponents', ['c1']);
      let pending;
      await session.store.act(() => {
        pending = copyComponents({ isCloning: true, ...(entry === 'menu' ? { componentIds: ['c1'] } : {}) });
      });
      await started.promise;
      expect(screen.queryByText('Component cloned successfully')).not.toBeInTheDocument();
      await session.store.act(async () => {
        release.resolve();
        await pending;
      });
      await screen.findByText('App could not be saved.');
      expect(session.store.read((s) => Object.keys(s.getCurrentPageComponents()))).toHaveLength(2);
      expect(session.store.read((s) => s.getSelectedComponents())).toEqual(['c1']);
      expect(frame).not.toHaveBeenCalled();
      expect(screen.queryByText('Component cloned successfully')).not.toBeInTheDocument();
    } finally {
      release.resolve();
      frame.mockRestore();
    }
  }
);

// Break this catches: moving the clone toast loses the keyboard success notification or emits it before saving.
test('CMENU-13 keyboard duplicate announces success only after persistence', async () => {
  const { session, started, release } = setup();
  const frame = jest.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 1);
  try {
    await session.store.act('setSelectedComponents', ['c1']);
    await session.store.act(() => {
      copyComponents({ isCloning: true });
    });
    await started.promise;
    expect(screen.queryByText('Component cloned successfully')).not.toBeInTheDocument();
    await session.store.act(() => {
      release.resolve();
    });
    await screen.findByText('Component cloned successfully');
    await waitFor(() => expect(session.store.read((s) => s.getSelectedComponents())).not.toEqual(['c1']));
    expect(frame).toHaveBeenCalledTimes(1);
  } finally {
    release.resolve();
    frame.mockRestore();
  }
});

// Break this catches: failed ordinary paste broadcasts unsaved components, reports success, or consumes a cut clipboard.
test.each([
  [false, 500],
  [true, 500],
  [false, 200],
  [true, 200],
])(
  'CMENU-13 cut=%s paste with HTTP %s gates clipboard, toast and multiplayer on persistence',
  async (isCut, status) => {
    const { session, started, release } = setup(status);
    const doc = new Y.Doc();
    const updates = doc.getMap('updates');
    const frame = jest.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 1);
    try {
      await session.store.act((s) => {
        s.multiplayer.setYMap(updates);
        s.setSelectedComponents(['c1']);
      });
      const payload = {
        isCut,
        isCloning: false,
        pageId: 'source-page',
        newComponents: [{ ...componentDefinition('pasted', 'text2', 'Text'), events: [] }],
      };
      await navigator.clipboard.writeText(JSON.stringify(payload));
      await session.store.act(async () => {
        const pending = pasteComponents(undefined, payload);
        await started.promise;
        expect(updates.get('updates')).toBeUndefined();
        expect(screen.queryByText('Component pasted successfully')).not.toBeInTheDocument();
        expect(JSON.parse(await navigator.clipboard.readText())).toEqual(payload);
        release.resolve();
        await pending;
      });
      expect(session.store.read((s) => Object.keys(s.getCurrentPageComponents()))).toHaveLength(2);
      expect(session.store.read((s) => s.getSelectedComponents())).toEqual(['c1']);
      expect(frame).not.toHaveBeenCalled();
      if (status === 500) {
        expect(screen.getByText('App could not be saved.')).toBeInTheDocument();
        expect({
          success: screen.queryByText('Component pasted successfully'),
          broadcast: updates.get('updates'),
          clipboard: JSON.parse(await navigator.clipboard.readText()),
        }).toEqual({ success: null, broadcast: undefined, clipboard: payload });
      } else {
        expect(screen.getAllByText('Component pasted successfully')).toHaveLength(1);
        expect(updates.get('updates')).toMatchObject({ type: 'components', operation: 'create' });
        expect(JSON.parse(await navigator.clipboard.readText())).toEqual(
          isCut ? { ...payload, isCut: false, pageId: 'page-1' } : payload
        );
      }
    } finally {
      release.resolve();
      frame.mockRestore();
      doc.destroy();
    }
  }
);

// Break this catches: a save finishing after navigation selects the old duplicate and queues reveal in the new context.
test.each(['page', 'version'])(
  'CMENU-14 %s change during save cannot steal selection or queue scroll',
  async (context) => {
    const { session, started, release } = setup();
    const frame = jest.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 1);
    try {
      await session.store.act((s) => {
        s.setCurrentVersionId('version-1');
        s.setPages([
          { id: 'page-1', name: 'Home', handle: 'home', components: s.getCurrentPageComponents() },
          {
            id: 'page-2',
            name: 'Other',
            handle: 'other',
            components: { c2: componentDefinition('c2', 'text2', 'Text') },
          },
        ]);
        s.setSelectedComponents(['c1']);
      });
      await session.store.act(async (s) => {
        const pending = copyComponents({ isCloning: true, componentIds: ['c1'] });
        await started.promise;
        if (context === 'page') {
          s.setCurrentPageId('page-2');
          s.setSelectedComponents(['c2']);
        } else {
          s.setCurrentVersionId('version-2');
          s.setSelectedComponents(['c1']);
        }
        release.resolve();
        await pending;
      });
      expect(session.store.read((s) => s.getSelectedComponents())).toEqual(context === 'page' ? ['c2'] : ['c1']);
      expect(frame).not.toHaveBeenCalled();
      expect(screen.queryByText('Component cloned successfully')).not.toBeInTheDocument();
    } finally {
      release.resolve();
      frame.mockRestore();
    }
  }
);

// Break this catches: completion steals a selection made during either the save or keyboard debounce.
test.each(['menu-save', 'keyboard-save', 'keyboard-debounce'])(
  'CMENU-18 %s duplicate preserves a newer selection',
  async (entry) => {
    const { session, started, release } = setup();
    seedApp({ c1: componentDefinition('c1', 'text1', 'Text'), c2: componentDefinition('c2', 'text2', 'Text') });
    const frame = jest.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 1);
    try {
      await session.store.act('setSelectedComponents', ['c1']);
      let pending;
      await session.store.act(() => {
        pending = copyComponents({ isCloning: true, ...(entry === 'menu-save' ? { componentIds: ['c1'] } : {}) });
      });
      if (entry === 'keyboard-debounce') await session.store.act('setSelectedComponents', ['c2']);
      await started.promise;
      if (entry !== 'keyboard-debounce') await session.store.act('setSelectedComponents', ['c2']);
      await session.store.act(async () => {
        release.resolve();
        await pending;
      });
      await screen.findByText('Component cloned successfully');
      expect(session.store.read((s) => s.getSelectedComponents())).toEqual(['c2']);
      expect(frame).not.toHaveBeenCalled();
    } finally {
      release.resolve();
      frame.mockRestore();
    }
  }
);

// Break this catches: a root-level copy hides copies whose uncopied parent is another container.
test('CMENU-19 cross-parent keyboard duplicate selects every copied root but no copied descendants', async () => {
  const { session, started, release } = setup();
  const originals = {
    root: componentDefinition('root', 'root', 'Container'),
    nested: componentDefinition('nested', 'nested', 'Text'),
    box: componentDefinition('box', 'box', 'Container'),
    child: componentDefinition('child', 'child', 'Text'),
  };
  originals.nested.component.parent = 'root';
  originals.child.component.parent = 'box';
  seedApp(originals);
  const frame = jest.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 1);
  try {
    await session.store.act('setSelectedComponents', ['root', 'child']);
    await session.store.act(() => {
      copyComponents({ isCloning: true });
    });
    await started.promise;
    await session.store.act(() => {
      release.resolve();
    });
    await screen.findByText('Component cloned successfully');
    const copies = session.store.read((s) =>
      Object.entries(s.getCurrentPageComponents()).filter(([id]) => !originals[id])
    );
    expect(copies).toHaveLength(3);
    const rootCopy = copies.find(([, c]) => c.component.component === 'Container')[0];
    const childCopy = copies.find(([, c]) => c.component.parent === 'box')[0];
    expect(session.store.read((s) => s.getSelectedComponents())).toEqual([rootCopy, childCopy]);
    expect(frame).toHaveBeenCalledTimes(1);
  } finally {
    release.resolve();
    frame.mockRestore();
  }
});

// Break this catches: a queued keyboard duplicate writes its old payload into a page/version opened during debounce.
test.each(['page', 'version'])(
  'CMENU-21 %s change during keyboard debounce cancels the old duplicate',
  async (context) => {
    let requests = 0;
    const session = new AppBuilderTestSession({
      scenario: {
        surface: 'app-editor',
        capabilities: {
          time: {},
          network: [
            {
              method: 'put',
              url: '*/v2/apps/*/versions/*/components/batch',
              json: () => {
                requests += 1;
                return {};
              },
            },
          ],
        },
      },
    });
    seedApp({ c1: componentDefinition('c1', 'text1', 'Text') });
    session.render(<Toaster />);
    await session.store.act((s) => {
      s.setCurrentVersionId('version-1');
      s.setPages([
        { id: 'page-1', name: 'Home', handle: 'home', components: s.getCurrentPageComponents() },
        {
          id: 'page-2',
          name: 'Other',
          handle: 'other',
          components: { c2: componentDefinition('c2', 'text2', 'Text') },
        },
      ]);
      s.setSelectedComponents(['c1']);
      copyComponents({ isCloning: true });
      if (context === 'page') {
        s.setCurrentPageId('page-2');
        s.setSelectedComponents(['c2']);
      } else s.setCurrentVersionId('version-2');
    });
    await session.store.act(async () => {
      await jest.advanceTimersByTimeAsync(300);
    });
    expect(requests).toBe(0);
    expect(session.store.read((s) => Object.keys(s.getCurrentPageComponents()))).toEqual(
      context === 'page' ? ['c2'] : ['c1']
    );
    expect(screen.queryByText('Component cloned successfully')).not.toBeInTheDocument();
  }
);
