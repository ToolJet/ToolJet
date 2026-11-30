import { boxHeightWhileResizing, draggedHeight, hideMinimumGuide, showMinimumGuide } from '../minimumGuide';

// Dragging a grown widget's bottom edge below its content sets its minimum (D3). The box stays at its content's height
// while the edge is dragged, and a dashed line shows the minimum being set (D11): nothing jumps on release.
describe('the minimum guide while a grown widget is resized', () => {
  it('[Grid-MINGUIDE-001] keeps the box at its content while the edge is dragged above it, and follows it below', () => {
    expect(boxHeightWhileResizing({ dragged: 60, grownTo: 160 })).toBe(160);
    expect(boxHeightWhileResizing({ dragged: 240, grownTo: 160 })).toBe(240);
    // A widget that has not grown: its content height is not known, so the box follows the edge as before.
    expect(boxHeightWhileResizing({ dragged: 60, grownTo: null })).toBe(60);
  });

  it('[Grid-MINGUIDE-002] draws a dashed line at the minimum, saying what is set and what the content needs', () => {
    const box = document.createElement('div');
    showMinimumGuide(box, { minimum: 63, content: 160 });
    const guide = box.querySelector('[data-minimum-guide]');
    // On a grid row, as it will be saved.
    expect(guide.style.top).toBe('60px');
    expect(guide.textContent).toBe('Min 60px · content 160px');

    showMinimumGuide(box, { minimum: 80, content: 160 });
    expect(box.querySelectorAll('[data-minimum-guide]')).toHaveLength(1);
    expect(box.querySelector('[data-minimum-guide]').style.top).toBe('80px');
  });

  it('[Grid-MINGUIDE-003] takes the line away once the edge is back at or below the content, and on release', () => {
    const box = document.createElement('div');
    showMinimumGuide(box, { minimum: 60, content: 160 });
    showMinimumGuide(box, { minimum: 160, content: 160 });
    expect(box.querySelector('[data-minimum-guide]')).toBeNull();

    showMinimumGuide(box, { minimum: 60, content: 160 });
    hideMinimumGuide(box);
    expect(box.querySelector('[data-minimum-guide]')).toBeNull();
    expect(() => hideMinimumGuide(box)).not.toThrow();
  });

  it('[Grid-MINGUIDE-004] measures the dragged height from where the pointer started, not from the box held at its content', () => {
    // Moveable reports the box's current height plus the last move: with the box held at its content (160), dragging
    // up 100 px and back down 20 px must read 80, not 180.
    const start = { startHeight: 160, startY: 500 };
    expect(draggedHeight({ ...start, clientY: 400 })).toBe(60);
    expect(draggedHeight({ ...start, clientY: 420 })).toBe(80);
    expect(draggedHeight({ ...start, clientY: 560 })).toBe(220);
    // Never below a grid row.
    expect(draggedHeight({ ...start, clientY: 0 })).toBe(10);
  });
});
