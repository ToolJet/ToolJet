/**
 * Dynamic height in the editor (Phase C): a widget with Dynamic height on takes part in the editor as it does in the
 * viewer. Its canvas box is watched by the app's height registry, and the height reported for it is the height it is
 * placed at. A hidden one is drawn as a thin strip and keeps the room it was drawn with (decision D7), and takes its
 * content's height again when shown.
 *
 * Real store, scheduler, engine, WidgetWrapper and widgets. The browser is faked: a ResizeObserver whose reports each
 * spec delivers (the session's `observers` capability installs one that never reports).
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
  id: 'editor-dynamic-height',
  name: 'Dynamic height in the editor',
  primarySeam: 'rtl',
  surface: 'app-editor',
  edition: 'ce',
  environment: 'development',
  layout: 'desktop',
  version: 'draft',
  transferPath: 'not-applicable',
  access: 'authenticated',
  capabilities: { observers: true, dnd: true, media: { matches: false } },
});

const s = () => useStore.getState();

// Every widget the engine measures (no height contract) that has a Dynamic height property.
const MEASURED_TYPES = [
  'Text',
  'TextArea',
  'Html',
  'Navigation',
  'CodeEditor',
  'JSONEditor',
  'JSONExplorer',
  'KeyValuePair',
  'RichTextEditor',
  'Statistics',
  'Timeline',
  'Image',
  'Link',
  'Tags',
  'TagsInput',
  'TreeSelect',
  'RadioButtonV2',
  'ButtonGroupV2',
  'ReorderableList',
  'FilePicker',
  'Table',
];

// Properties a widget needs besides Dynamic height for it to apply: a ButtonGroup in a row keeps its drawn height.
const EXTRA_PROPERTIES = { ButtonGroupV2: { layout: binding('column') } };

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

describe('dynamic height in the editor', () => {
  let session;
  let originalResizeObserver;

  beforeAll(() => Promise.all([import('@/AppBuilder/Widgets/NewTable/Table')]));

  beforeEach(() => {
    session = new AppBuilderTestSession({ scenario });
    originalResizeObserver = globalThis.ResizeObserver;
    FakeResizeObserver.all = [];
    globalThis.ResizeObserver = FakeResizeObserver;
    // The canvas's scroll area, which an Image's lazy loading listens to.
    const canvas = document.createElement('div');
    canvas.className = 'canvas-content';
    document.body.appendChild(canvas);
  });

  afterEach(() => {
    globalThis.ResizeObserver = originalResizeObserver;
    document.querySelector('.canvas-content')?.remove();
  });

  it.each(MEASURED_TYPES)(
    '[DynamicHeight-EDITOR-001] %s with Dynamic height is placed in the editor at the height its box is drawn at',
    async (type) => {
      const definition = componentDefinition('w1', 'widget1', type, {
        dynamicHeight: binding('{{true}}'),
        ...EXTRA_PROPERTIES[type],
      });
      definition.layouts = { desktop: { top: 0, left: 0, width: 10, height: 40 } };
      seedApp({ w1: definition });
      s().setEditorLoading(false, 'canvas');
      s().setCurrentMode('edit', 'canvas');

      session.render(
        <WidgetWrapper
          id="w1"
          moduleId="canvas"
          mode="edit"
          currentLayout="desktop"
          gridWidth={20}
          inCanvas
          onOptionChange={() => {}}
          onOptionsChange={() => {}}
        />
      );
      const box = await waitFor(() => {
        const element = document.querySelector('.ele-w1');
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
      expect(s().temporaryLayouts.w1).toEqual({ top: 0, height: 300 });
    }
  );
  describe('a widget hidden in the editor', () => {
    // A Text with Dynamic height drawn 40 tall, and a Button 20px under it.
    const seedPage = () => {
      const text = componentDefinition('w1', 'widget1', 'Text', { dynamicHeight: binding('{{true}}') });
      text.layouts = { desktop: { top: 0, left: 0, width: 10, height: 40 } };
      const below = componentDefinition('w2', 'widget2', 'Button');
      below.layouts = { desktop: { top: 60, left: 0, width: 10, height: 40 } };
      seedApp({ w1: text, w2: below });
      s().setEditorLoading(false, 'canvas');
      s().setCurrentMode('edit', 'canvas');
    };
    const renderText = () =>
      session.render(
        <WidgetWrapper
          id="w1"
          moduleId="canvas"
          mode="edit"
          currentLayout="desktop"
          gridWidth={20}
          inCanvas
          onOptionChange={() => {}}
          onOptionsChange={() => {}}
        />
      );
    // Renders the Text and has its box report 300.
    const growTo300 = async () => {
      renderText();
      const box = await waitFor(() => {
        const element = document.querySelector('.ele-w1');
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
      expect(s().temporaryLayouts.w2).toEqual({ top: 320, height: 40 });
    };
    // The designer turns its Visibility property off or on.
    const setVisible = async (visible) => {
      act(() =>
        s().setComponentProperty('w1', 'visibility', `{{${visible}}}`, 'properties', 'value', false, 'canvas', {
          skipUndoRedo: true,
          saveAfterAction: false,
        })
      );
      // The widget asks for a pass when it is shown or hidden.
      await waitFor(() => {
        s().getDynamicHeightScheduler().flush();
        expect(s().temporaryLayouts.w1.height).toBe(visible ? 300 : 40);
      });
    };

    it('[DynamicHeight-EDITOR-002] keeps the room it was drawn with, whatever its content', async () => {
      seedPage();
      await growTo300();
      await setVisible(false);
      expect(s().temporaryLayouts.w2).toEqual({ top: 60, height: 40 });
    });

    it('[DynamicHeight-EDITOR-003] takes its content height again when shown, without a new report', async () => {
      seedPage();
      await growTo300();
      await setVisible(false);
      await setVisible(true);
      expect(s().temporaryLayouts.w2).toEqual({ top: 320, height: 40 });
    });
  });
});
