import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import ComponentMenuOverlay from '../ComponentMenuOverlay';

// Break this catches: dismissing a context menu also fires when clicking its own actions.
test('CONTEXT-07 the portal menu dismisses only on outside press, Escape or external scrolling', () => {
  const onClose = jest.fn();
  render(
    <ComponentMenuOverlay position={{ x: 20, y: 30 }} onClose={onClose}>
      <button>Action</button>
    </ComponentMenuOverlay>
  );
  const action = screen.getByRole('button', { name: 'Action' });
  expect(document.body).toContainElement(action);
  fireEvent.mouseDown(action);
  fireEvent.scroll(action);
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.mouseDown(document.body);
  expect(onClose).toHaveBeenCalledTimes(1);
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(onClose).toHaveBeenCalledTimes(2);
  fireEvent.scroll(window);
  expect(onClose).toHaveBeenCalledTimes(3);
});
