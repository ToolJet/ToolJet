/**
 * Dynamic height of the Module widgets in the editor (dynamic height revamp C11). A module instance with Dynamic height
 * on is measured in the app editor as in the released app, and a module's root follows its content in the module
 * editor.
 *
 * Real store, scheduler, engine, WidgetWrapper and Module widgets (EE edition). The browser is faked: a ResizeObserver
 * whose reports each spec delivers, as editorDynamicHeight.spec.jsx does.
 */
import React from 'react';
import { act, waitFor } from '@testing-library/react';
import WidgetWrapper from '@/AppBuilder/AppCanvas/WidgetWrapper';
import useStore from '@/AppBuilder/_stores/store';
import {
  AppBuilderTestSession,
  defineAppBuilderScenario,
  seedApp,
  componentDefinition,
  binding,
} from '@/test/app-builder';

const scenario = defineAppBuilderScenario({
  id: 'editor-module-dynamic-height',
  name: 'Dynamic height of the Module widgets in the editor',
  primarySeam: 'rtl',
  surface: 'app-editor',
  edition: 'ee',
  environment: 'development',
  layout: 'desktop',
  version: 'draft',
  transferPath: 'not-applicable',
  access: 'authenticated',
  capabilities: { observers: true, dnd: true, media: { matches: false } },
});

const s = () => useStore.getState();
const INSTANCE = '00000000-0000-4000-8000-000000000050';
const ROOT = '00000000-0000-4000-8000-000000000051';

// The browser's ResizeObserver, made to report.
class FakeResizeObserver {
  static all = [];

  constructor(callback) {
    this.callback = callback;
    this.observed = new Set();
    FakeResizeObserver.all.push(this);
  }

  observe(element) {
    this.observed.add(element);
  }

  unobserve(element) {
    this.observed.delete(element);
  }

  disconnect() {
    this.observed.clear();
  }
}
const watching = (element) => FakeResizeObserver.all.find((observer) => observer.observed.has(element));

const renderInEditor = (session, id) =>
  session.render(
    <WidgetWrapper
      id={id}
      moduleId="canvas"
      mode="edit"
      currentLayout="desktop"
      gridWidth={20}
      inCanvas
      onOptionChange={() => {}}
      onOptionsChange={() => {}}
    />
  );

describe('dynamic height of the Module widgets in the editor', () => {
  let session;
  let originalResizeObserver;

  beforeEach(() => {
    session = new AppBuilderTestSession({ scenario });
    originalResizeObserver = globalThis.ResizeObserver;
    FakeResizeObserver.all = [];
    globalThis.ResizeObserver = FakeResizeObserver;
  });

  afterEach(() => {
    globalThis.ResizeObserver = originalResizeObserver;
  });

  it('[DynamicHeight-EDITOR-018] places a module instance with Dynamic height at the height its box is drawn at', async () => {
    const instance = componentDefinition(INSTANCE, 'module1', 'ModuleViewer', { dynamicHeight: binding('{{true}}') });
    instance.layouts = { desktop: { top: 0, left: 0, width: 10, height: 100 } };
    seedApp({ [INSTANCE]: instance });
    s().setEditorLoading(false, 'canvas');
    s().setCurrentMode('edit', 'canvas');

    renderInEditor(session, INSTANCE);
    const box = await waitFor(() => {
      const element = document.querySelector(`.ele-${INSTANCE}`);
      expect(element).not.toBeNull();
      return element;
    });
    const registry = await waitFor(() => {
      const observer = watching(box);
      expect(observer).toBeDefined();
      return observer;
    });

    act(() => registry.callback([{ target: box, borderBoxSize: [{ blockSize: 300 }] }]));
    s().getDynamicHeightScheduler().flush();
    expect(s().temporaryLayouts[INSTANCE]).toEqual({ top: 0, height: 300 });
  });

  it('[DynamicHeight-EDITOR-019] lets a module root with Dynamic height follow its box in the module editor', async () => {
    const root = componentDefinition(ROOT, 'moduleContainer', 'ModuleContainer', {
      dynamicHeight: binding('{{true}}'),
    });
    root.layouts = { desktop: { top: 30, left: 0, width: 43, height: 200 } };
    seedApp({ [ROOT]: root });
    s().setEditorLoading(false, 'canvas');
    s().setCurrentMode('edit', 'canvas');

    renderInEditor(session, ROOT);
    const canvas = await waitFor(() => {
      const element = document.querySelector('.module-container-canvas');
      expect(element).not.toBeNull();
      return element;
    });
    // As tall as the box dynamic height draws, not the 200 px it was saved at.
    expect(canvas.style.height).toBe('100%');
  });
});
