import React, { useState } from 'react';
import { act, render, screen } from '@testing-library/react';
import { useExclusivePanel } from '../exclusivePanels';

// A stand-in for any right-side panel: its own open state, a button to open it, and how it closes.
let setters = {};
let closes = {};
function Panel({ id, initiallyOpen = false }) {
  const [open, setOpen] = useState(initiallyOpen);
  setters[id] = setOpen;
  closes[id] ??= jest.fn();
  useExclusivePanel(id, open, () => {
    closes[id]();
    setOpen(false);
  });
  return <div data-testid={id}>{open ? 'open' : 'closed'}</div>;
}
const state = (id) => screen.getByTestId(id).textContent;
const open = (id) => act(() => setters[id](true));

describe('right-side panels open one at a time', () => {
  beforeEach(() => {
    setters = {};
    closes = {};
  });

  it('closes the open panel when another one opens', () => {
    render(
      <>
        <Panel id="sidebar" />
        <Panel id="code" />
      </>
    );
    open('sidebar');
    open('code');
    expect([state('sidebar'), state('code')]).toEqual(['closed', 'open']);
    open('sidebar');
    expect([state('sidebar'), state('code')]).toEqual(['open', 'closed']);
  });

  it('includes a panel added later without changes to the others', () => {
    render(
      <>
        <Panel id="sidebar" />
        <Panel id="code" />
        <Panel id="history" />
      </>
    );
    open('code');
    open('history');
    expect([state('sidebar'), state('code'), state('history')]).toEqual(['closed', 'closed', 'open']);
  });

  it('closes only panels that are open', () => {
    render(
      <>
        <Panel id="sidebar" />
        <Panel id="code" />
        <Panel id="history" />
      </>
    );
    open('sidebar');
    open('code');
    expect(closes.sidebar).toHaveBeenCalledTimes(1);
    expect(closes.history).not.toHaveBeenCalled();
  });

  it('closes the others when a panel mounts already open', () => {
    const { rerender } = render(<Panel id="sidebar" />);
    open('sidebar');
    rerender(
      <>
        <Panel id="sidebar" />
        <Panel id="code" initiallyOpen />
      </>
    );
    expect([state('sidebar'), state('code')]).toEqual(['closed', 'open']);
  });

  it('forgets a panel once it unmounts', () => {
    const { rerender } = render(
      <>
        <Panel id="sidebar" />
        <Panel id="code" />
      </>
    );
    open('sidebar');
    const sidebarClose = closes.sidebar;
    rerender(<Panel id="code" />);
    open('code');
    expect(sidebarClose).not.toHaveBeenCalled();
  });
});
