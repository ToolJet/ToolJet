import { act, renderHook } from '@testing-library/react';
import { useMenuPlacement } from '../useMenuPlacement';

const realHeight = window.innerHeight;
const fieldAt = (top, bottom) => ({ current: { getBoundingClientRect: () => ({ top, bottom }) } });
const resizeTo = (height) =>
  act(() => {
    window.innerHeight = height;
    window.dispatchEvent(new Event('resize'));
  });

describe('useMenuPlacement', () => {
  beforeEach(() => {
    window.innerHeight = 950;
  });
  afterEach(() => {
    window.innerHeight = realHeight;
  });

  test('keeps the default until the window changes size', () => {
    // Break this catches: a new menu side for existing apps when no keyboard opens.
    const field = fieldAt(560, 600);
    const { result } = renderHook(() => useMenuPlacement(true, field, 'auto'));
    expect(result.current).toEqual({ menuPlacement: 'auto', maxMenuHeight: 300 });
  });

  test.each([
    ['low on the screen goes above', [560, 600], { menuPlacement: 'top', maxMenuHeight: 300 }],
    ['high on the screen stays below', [60, 100], { menuPlacement: 'bottom', maxMenuHeight: 300 }],
    ['in the middle gets shorter to fit', [300, 340], { menuPlacement: 'bottom', maxMenuHeight: 252 }],
  ])('a menu of a field %s when the keyboard opens', (_name, [top, bottom], expected) => {
    // Break this catches: a menu that stays where it opened, under the keyboard.
    const field = fieldAt(top, bottom);
    const { result } = renderHook(() => useMenuPlacement(true, field, 'auto'));
    resizeTo(660);
    expect(result.current).toEqual(expected);
  });

  test('goes back to the default when the menu closes', () => {
    // Break this catches: the next opening uses the side of the last keyboard.
    const field = fieldAt(560, 600);
    const { result, rerender } = renderHook(({ open }) => useMenuPlacement(open, field, 'auto'), {
      initialProps: { open: true },
    });
    resizeTo(660);
    expect(result.current.menuPlacement).toBe('top');
    rerender({ open: false });
    expect(result.current).toEqual({ menuPlacement: 'auto', maxMenuHeight: 300 });
  });
});
