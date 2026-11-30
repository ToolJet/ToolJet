/**
 * The selection outline follows a widget that dynamic height moves or grows.
 *
 * Moveable draws the outline as its own element and measures the widget only when asked. A dynamic height pass moves
 * widgets without a new selection or a new saved layout, so nothing used to ask: the outline kept the widget's old
 * size until it was selected again. After every pass that moved something, the outlines of the selected and the
 * hovered widgets are measured again; never the others, which nobody sees.
 */
import { renderHook, act } from '@testing-library/react';
import useStore from '@/AppBuilder/_stores/store';
import useTransientStore from '@/AppBuilder/_stores/transientStore';
import { useOutlinesFollowPlacement } from '../../useOutlinesFollowPlacement';

// Moveable as Grid holds it: one manager per widget while a single widget is selected (individual groups), one box
// around all of them for a group selection.
const fakeMoveable = ({ grouped = false } = {}) => {
  const managers = ['a', 'b', 'c'].map((id) => ({ props: { target: { id } }, updateRect: jest.fn() }));
  return {
    props: { individualGroupable: !grouped },
    moveable: grouped ? {} : { moveables: managers },
    updateRect: jest.fn(),
    refreshed: () => managers.filter((m) => m.updateRect.mock.calls.length > 0).map((m) => m.props.target.id),
  };
};

// A dynamic height pass that moved something writes new rendered layouts.
const pass = (layouts) => act(() => useStore.getState().setTemporaryLayouts(layouts));

const GESTURES = {
  dragging: { draggingComponentId: 'a' },
  resizing: { resizingComponentId: 'a' },
  'group dragging': { isGroupDragging: true },
  'group resizing': { isGroupResizing: true },
};
const RELEASED = {
  draggingComponentId: null,
  resizingComponentId: null,
  isGroupDragging: false,
  isGroupResizing: false,
};

describe('useOutlinesFollowPlacement', () => {
  let moveable;
  const mount = (options) => {
    moveable = fakeMoveable(options);
    const ref = { current: moveable };
    renderHook(() => useOutlinesFollowPlacement(ref));
    // What mounting measured is not what these specs are about.
    moveable.moveable.moveables?.forEach((m) => m.updateRect.mockClear());
    moveable.updateRect.mockClear();
  };

  beforeEach(() => {
    act(() => {
      useStore.setState({ selectedComponents: ['a'], temporaryLayouts: {}, ...RELEASED });
      useTransientStore.setState({ hoveredComponentForGrid: '' });
    });
  });

  it('[Grid-OUTLINE-001] measures the selected widget’s outline again after a pass that moved something, and no other', () => {
    mount();
    pass({ a: { top: 0, height: 140 }, b: { top: 160, height: 40 } });
    expect(moveable.refreshed()).toEqual(['a']);
    expect(moveable.updateRect).not.toHaveBeenCalled();
  });

  it('[Grid-OUTLINE-002] measures the hovered widget’s outline again too', () => {
    act(() => useTransientStore.setState({ hoveredComponentForGrid: 'c' }));
    mount();
    pass({ b: { top: 160, height: 40 } });
    expect(moveable.refreshed()).toEqual(['a', 'c']);
  });

  it('[Grid-OUTLINE-003] measures nothing when no pass wrote', () => {
    mount();
    act(() => useStore.setState({ selectedComponents: ['a'], someUnrelatedFlag: true }));
    expect(moveable.refreshed()).toEqual([]);
  });

  it.each(Object.entries(GESTURES))(
    '[Grid-OUTLINE-004] waits while %s, and measures once it is let go',
    (_, gesture) => {
      mount();
      act(() => useStore.setState(gesture));
      pass({ a: { top: 0, height: 140 } });
      expect(moveable.refreshed()).toEqual([]);
      act(() => useStore.setState(RELEASED));
      expect(moveable.refreshed()).toEqual(['a']);
    }
  );

  it('[Grid-OUTLINE-007] measures a widget’s outline when it is hovered, after a pass moved it', () => {
    // b sat under a widget that grew: nobody saw its outline then, and it only shows once b is hovered.
    mount();
    pass({ a: { top: 0, height: 140 }, b: { top: 160, height: 40 } });
    expect(moveable.refreshed()).toEqual(['a']);
    act(() => useTransientStore.setState({ hoveredComponentForGrid: 'b' }));
    expect(moveable.refreshed()).toEqual(['a', 'b']);
  });

  it('[Grid-OUTLINE-005] measures the one box around a group selection', () => {
    act(() => useStore.setState({ selectedComponents: ['a', 'b'] }));
    mount({ grouped: true });
    pass({ a: { top: 0, height: 140 } });
    expect(moveable.updateRect).toHaveBeenCalledTimes(1);
  });
});
