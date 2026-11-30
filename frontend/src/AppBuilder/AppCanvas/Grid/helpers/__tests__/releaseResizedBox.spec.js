import { releaseResizedBox } from '../releaseResizedBox';

// Moveable sizes a box by writing its inline width and height while it is resized. A box that follows its content
// (Dynamic height) is drawn at height: auto by React, which never writes that again, so a height left inline froze
// the box at the size it was resized to (F3, F12).
describe('releaseResizedBox', () => {
  const box = () => {
    const element = document.createElement('div');
    element.style.height = '140px';
    element.style.width = '200px';
    return element;
  };

  it('[Grid-RELEASE-001] gives a box that follows its content its height back', () => {
    const element = box();
    releaseResizedBox(element, { followsContent: true });
    expect(element.style.height).toBe('');
    expect(element.style.width).toBe('200px');
  });

  it('[Grid-RELEASE-002] leaves the height of a box drawn at a fixed height', () => {
    // React writes its new height after the resize is saved.
    const element = box();
    releaseResizedBox(element, { followsContent: false });
    expect(element.style.height).toBe('140px');
  });
});
