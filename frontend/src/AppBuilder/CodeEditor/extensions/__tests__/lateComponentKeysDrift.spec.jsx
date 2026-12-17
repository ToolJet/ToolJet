import { act } from '@testing-library/react';
import { componentTypes } from '@/AppBuilder/WidgetManager/componentTypes';
import { createWidgetHarness } from '@/AppBuilder/Widgets/widgetHarness';
import { LATE_COMPONENT_KEYS } from '../lateComponentKeys';

// Mounts every registered widget once and compares what it really publishes with what the linter believes it can
// publish. A key missing from both the definition and LATE_COMPONENT_KEYS would get an `unknown-property` Warning
// on a component that has not mounted yet.
describe.each(componentTypes.map((definition) => [definition.component, definition]))('%s', (type, definition) => {
  const widget = createWidgetHarness({ componentType: type, handle: 'w1', id: 'w1' });
  afterEach(() => widget.teardown());

  // Break this catches: a widget starts publishing a key nobody declared, so the linter calls a valid read unknown.
  it('publishes only keys the linter knows', async () => {
    await widget.setup();
    widget.render();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    const known = new Set([
      'id',
      ...Object.keys(definition.exposedVariables ?? {}),
      ...(definition.actions ?? []).map((action) => action.handle),
      ...(LATE_COMPONENT_KEYS[type] ?? []),
    ]);
    expect(Object.keys(widget.exposed() ?? {}).filter((key) => !known.has(key))).toEqual([]);
  });
});
