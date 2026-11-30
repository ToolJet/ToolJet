import { createGridRowFill, roundUpToGridRow, toGridRows } from '../gridRowFill';

// A widget's canvas box as WidgetWrapper and RenderWidget draw it: the box, its `.canvas-component`, and the
// widget's own root inside that.
const canvasBox = ({ rootPadding } = {}) => {
  const box = document.createElement('div');
  const canvasComponent = document.createElement('div');
  canvasComponent.className = 'canvas-component';
  const root = document.createElement('div');
  if (rootPadding) root.style.paddingBottom = rootPadding;
  canvasComponent.appendChild(root);
  box.appendChild(canvasComponent);
  document.body.appendChild(box);
  return { box, root };
};

describe('dynamic height: whole grid rows', () => {
  let frames;
  let fill;
  // Runs the frames queued so far, as the browser does before its next paint.
  const nextFrame = () => frames.splice(0).forEach((callback) => callback());

  beforeEach(() => {
    document.body.innerHTML = '';
    frames = [];
    fill = createGridRowFill({ requestFrame: (callback) => frames.push(callback) });
  });

  it('[DynamicHeight-FILL-001] rounds a height up to the next 10px grid row', () => {
    expect([roundUpToGridRow(137), roundUpToGridRow(140), roundUpToGridRow(141)]).toEqual([140, 140, 150]);
  });

  it('[DynamicHeight-FILL-002] keeps a height the author set, on a grid line or not', () => {
    expect(toGridRows(45, 45)).toBe(45);
    expect(toGridRows(137, 45)).toBe(140);
  });

  it('[DynamicHeight-FILL-003] pads the widget’s own root up to the next grid row, on the next frame', () => {
    const { box, root } = canvasBox();
    fill.fillTo(box, 137);
    // Not inside the resize report itself: a change there would be measured again in the same frame.
    expect(root.style.paddingBottom).toBe('');
    nextFrame();
    expect(root.style.paddingBottom).toBe('3px');
    expect(fill.drawnFill(box)).toBe(3);
  });

  it('[DynamicHeight-FILL-004] adds to the root’s own padding, and gives it back once the content is on a row', () => {
    const { box, root } = canvasBox({ rootPadding: '8px' });
    fill.fillTo(box, 137);
    nextFrame();
    expect(root.style.paddingBottom).toBe('11px');
    fill.fillTo(box, 140);
    nextFrame();
    expect(root.style.paddingBottom).toBe('8px');
    expect(fill.drawnFill(box)).toBe(0);
  });

  it('[DynamicHeight-FILL-005] counts nothing as drawn once the widget redrew its padding or its root', () => {
    const { box, root } = canvasBox();
    fill.fillTo(box, 137);
    nextFrame();
    fill.resized(box);
    // The widget rendered its own padding over the fill.
    root.style.paddingBottom = '4px';
    expect(fill.drawnFill(box)).toBe(0);

    // The next fill goes on top of the widget's own padding.
    fill.fillTo(box, 137);
    nextFrame();
    fill.resized(box);
    expect(root.style.paddingBottom).toBe('7px');
    expect(fill.drawnFill(box)).toBe(3);
    // The widget swapped its root (a loading state, say): the new one has no fill.
    const canvasComponent = box.querySelector('.canvas-component');
    canvasComponent.replaceChild(document.createElement('div'), root);
    expect(fill.drawnFill(box)).toBe(0);
  });

  it('[DynamicHeight-FILL-006] pads the box instead when padding the root does not resize it', () => {
    // A root drawn at a fixed height does not grow with its padding, so the box is never resized.
    const { box, root } = canvasBox();
    fill.fillTo(box, 137);
    nextFrame();
    expect(root.style.paddingBottom).toBe('3px');
    nextFrame(); // no resize came
    expect(root.style.paddingBottom).toBe('');
    expect(box.style.paddingBottom).toBe('3px');
    expect(fill.drawnFill(box)).toBe(3);
  });

  it('[DynamicHeight-FILL-007] keeps padding the root once the box is resized by it', () => {
    const { box, root } = canvasBox();
    fill.fillTo(box, 137);
    nextFrame();
    fill.resized(box);
    nextFrame();
    expect(root.style.paddingBottom).toBe('3px');
    expect(box.style.paddingBottom).toBe('');
  });

  it('[DynamicHeight-FILL-008] pads the box of a widget that draws no root', () => {
    const box = document.createElement('div');
    document.body.appendChild(box);
    fill.fillTo(box, 137);
    nextFrame();
    expect(box.style.paddingBottom).toBe('3px');
  });

  it('[DynamicHeight-FILL-009] draws no fill for a widget that is not drawn', () => {
    const { box, root } = canvasBox();
    fill.fillTo(box, 137);
    nextFrame();
    fill.resized(box);
    // Hidden in the editor: its 1px strip, which would otherwise round up to a whole row.
    fill.fillTo(box, 1);
    nextFrame();
    expect(root.style.paddingBottom).toBe('');
    expect(fill.drawnFill(box)).toBe(0);
  });

  it('[DynamicHeight-FILL-010] takes its fill away when the widget is let go', () => {
    const { box, root } = canvasBox({ rootPadding: '8px' });
    fill.fillTo(box, 137);
    nextFrame();
    fill.release(box);
    expect(root.style.paddingBottom).toBe('8px');
    expect(fill.drawnFill(box)).toBe(0);
    // A frame still queued for it does nothing.
    fill.fillTo(box, 137);
    fill.release(box);
    nextFrame();
    expect(root.style.paddingBottom).toBe('8px');
  });
});
