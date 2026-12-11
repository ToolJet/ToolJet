/**
 * Hands a resized widget's box back to React. Moveable sizes the box by writing its inline width and height while it is
 * resized. A box drawn at a fixed height gets its new height from React once the resize is saved. A box that follows
 * its content (Dynamic height) is drawn at height: auto, which React never writes again, so a height left inline froze
 * it at the size it was resized to until a reload (F3, F12).
 *
 * @param {HTMLElement} box  the widget's canvas box
 * @param {{ followsContent: boolean }} options  whether the box is drawn at its content's height
 */
export const releaseResizedBox = (box, { followsContent }) => {
  if (followsContent) box.style.removeProperty('height');
};
