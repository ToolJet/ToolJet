import {
  boxHeightWhileResizing,
  boxTopWhileResizing,
  draggedHeight,
  hideMinimumGuide,
  showMinimumGuide,
} from '../minimumGuide';

// Dragging a grown widget's bottom edge below its content sets its minimum (D3). The box stays at its content's height
// while the edge is dragged, and a line with stripes down to the content shows the minimum being set (D11): nothing
// jumps on release.
describe('the minimum guide while a grown widget is resized', () => {
  it('[Grid-MINGUIDE-001] keeps the box at its content while the edge is dragged above it, and follows it below', () => {
    expect(boxHeightWhileResizing({ dragged: 60, grownTo: 160 })).toBe(160);
    expect(boxHeightWhileResizing({ dragged: 240, grownTo: 160 })).toBe(240);
    // A widget that has not grown: its content height is not known, so the box follows the edge as before.
    expect(boxHeightWhileResizing({ dragged: 60, grownTo: null })).toBe(60);
  });

  it('[Grid-MINGUIDE-002] draws the minimum as a line with stripes down to the content, and a label above it', () => {
    const box = document.createElement('div');
    showMinimumGuide(box, { minimum: 63, content: 160 });
    const guide = box.querySelector('[data-minimum-guide]');
    // On a grid row, as it will be saved; the stripes cover what the content keeps drawn below it.
    expect(guide.style.top).toBe('60px');
    expect(guide.style.height).toBe('100px');
    expect(guide.querySelector('[data-part="knob"]')).not.toBeNull();
    expect(guide.querySelector('[data-part="label"]').textContent).toBe('Min 60');

    showMinimumGuide(box, { minimum: 80, content: 160 });
    expect(box.querySelectorAll('[data-minimum-guide]')).toHaveLength(1);
    expect(guide.style.top).toBe('80px');
    expect(guide.style.height).toBe('80px');
  });

  it('[Grid-MINGUIDE-003] shows nothing while the edge is at or past the content, and comes back below it', () => {
    const box = document.createElement('div');
    showMinimumGuide(box, { minimum: 60, content: 160 });
    showMinimumGuide(box, { minimum: 182, content: 160 });
    expect(box.querySelector('[data-minimum-guide]')).toBeNull();
    // At the content's own height the minimum changes nothing either.
    showMinimumGuide(box, { minimum: 160, content: 160 });
    expect(box.querySelector('[data-minimum-guide]')).toBeNull();

    showMinimumGuide(box, { minimum: 120, content: 160 });
    expect(box.querySelector('[data-part="label"]').textContent).toBe('Min 120');
  });

  it('[Grid-MINGUIDE-005] takes the guide away on release', () => {
    const box = document.createElement('div');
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

  // The top edge mirrors the bottom one (D11): the bottom edge stays where it is drawn, the box stays at its content's
  // height, and the line shows the minimum where the top edge is dragged to.
  describe('by its top edge', () => {
    it('[Grid-MINGUIDE-006] measures the dragged height from the pointer, shorter as the top edge goes down', () => {
      const start = { startHeight: 160, startY: 500, edge: 'top' };
      expect(draggedHeight({ ...start, clientY: 600 })).toBe(60);
      expect(draggedHeight({ ...start, clientY: 580 })).toBe(80);
      expect(draggedHeight({ ...start, clientY: 440 })).toBe(220);
      expect(draggedHeight({ ...start, clientY: 2000 })).toBe(10);
    });

    it('[Grid-MINGUIDE-007] keeps the bottom edge where it is drawn, the box never shorter than its content', () => {
      // Drawn at 200–360 (160 of content): the top edge dragged to 300 leaves the box at 200–360.
      const start = { top: 200, startHeight: 160 };
      expect(boxTopWhileResizing({ ...start, edge: 'top', boxHeight: 160 })).toBe(200);
      // Dragged up past the content: the top follows the edge.
      expect(boxTopWhileResizing({ ...start, edge: 'top', boxHeight: 220 })).toBe(140);
      // The bottom edge moves the bottom: the top stays.
      expect(boxTopWhileResizing({ ...start, edge: 'bottom', boxHeight: 60 })).toBe(200);
    });

    it('[Grid-MINGUIDE-008] draws the line where the top edge is, with stripes up to the top of the content', () => {
      const box = document.createElement('div');
      // A minimum of 60 in a box of 160: the line is 60 above the bottom, the stripes above it.
      showMinimumGuide(box, { minimum: 58, content: 160, edge: 'top' });
      const guide = box.querySelector('[data-minimum-guide]');
      expect(guide.dataset.edge).toBe('top');
      expect(guide.style.top).toBe('0px');
      expect(guide.style.height).toBe('100px');
      expect(guide.querySelector('[data-part="label"]').textContent).toBe('Min 60');

      // Dragged up past the content: nothing shows.
      showMinimumGuide(box, { minimum: 200, content: 160, edge: 'top' });
      expect(box.querySelector('[data-minimum-guide]')).toBeNull();
    });
  });
});
