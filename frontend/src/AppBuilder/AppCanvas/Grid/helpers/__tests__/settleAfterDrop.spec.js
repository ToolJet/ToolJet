import { SETTLING_CLASS, cancelSettle, settleAfterDrop } from '../settleAfterDrop';

// Widgets a drop moves (a container with Dynamic height grew or shrank) slide into place instead of jumping (D10).
describe('settleAfterDrop', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('[Grid-SETTLE-001] lets the canvas slide its widgets for a moment after a drop, then measures the outlines again', () => {
    const canvas = document.createElement('div');
    const onSettled = jest.fn();
    settleAfterDrop(canvas, onSettled);
    expect(canvas.classList.contains(SETTLING_CLASS)).toBe(true);

    jest.advanceTimersByTime(150);
    expect(canvas.classList.contains(SETTLING_CLASS)).toBe(true);
    expect(onSettled).not.toHaveBeenCalled();

    // The pass after the drop runs a frame later, and its slide takes 150 ms.
    jest.advanceTimersByTime(150);
    expect(canvas.classList.contains(SETTLING_CLASS)).toBe(false);
    expect(onSettled).toHaveBeenCalledTimes(1);
  });

  it('[Grid-SETTLE-002] starts over on a second drop before the first settled, and settles once', () => {
    const canvas = document.createElement('div');
    const onSettled = jest.fn();
    settleAfterDrop(canvas, onSettled);
    jest.advanceTimersByTime(200);
    settleAfterDrop(canvas, onSettled);
    jest.advanceTimersByTime(200);
    expect(canvas.classList.contains(SETTLING_CLASS)).toBe(true);
    jest.advanceTimersByTime(100);
    expect(canvas.classList.contains(SETTLING_CLASS)).toBe(false);
    expect(onSettled).toHaveBeenCalledTimes(1);
  });

  it('[Grid-SETTLE-004] stops sliding at once when the next drag or resize starts', () => {
    // A widget resized or dragged while the canvas still slides would trail the pointer.
    const canvas = document.createElement('div');
    const onSettled = jest.fn();
    settleAfterDrop(canvas, onSettled);
    cancelSettle(canvas);
    expect(canvas.classList.contains(SETTLING_CLASS)).toBe(false);
    jest.advanceTimersByTime(300);
    expect(onSettled).not.toHaveBeenCalled();
    expect(() => cancelSettle(null)).not.toThrow();
  });

  it('[Grid-SETTLE-003] does nothing without a canvas', () => {
    expect(() => settleAfterDrop(null, jest.fn())).not.toThrow();
  });
});
