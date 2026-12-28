import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import PreviewSettings from '../PreviewSettings';
import { createAppBuilderControls } from '@/test/app-builder/controls';

jest.mock('@/AppBuilder/_stores/store', () => {
  const state = { setShowUndoRedoBtn: () => {}, editingVersion: null, selectedVersion: null };
  const useStore = (select) => select(state);
  useStore.getState = () => state;
  return { __esModule: true, default: useStore };
});
jest.mock('@/AppBuilder/Header/HeaderActions', () => ({
  __esModule: true,
  default: () => <div>width and layout</div>,
}));
jest.mock('@/AppBuilder/_contexts/ModuleContext', () => ({ useAppType: () => 'front-end' }));

// QA 2026-11-05: in Preview of a code app, the settings stayed open over the app after a click in it. The app runs in
// a frame, so the click never reached this document and rootClose never heard it.
describe('Preview settings', () => {
  // Opening the mobile menu loads both lazy editor chunks. Warm the actual modules
  // before exercising the menu so its interaction timeout measures the UI alone.
  beforeAll(async () => {
    await Promise.all([import('@/AppBuilder/Header/AppVersionsManager'), import('@/modules/Appbuilder/components')]);
  }, 60000);
  const controls = createAppBuilderControls();
  beforeEach(() => controls.media.match());
  afterEach(() => controls.restore());
  // Break this catches: a recording button rendered inside the transient menu disappears on the first app click.
  it.each([false, true])(
    'VP-01 opens the profiler and closes the settings menu (mobile %s)',
    async (isMobileLayout) => {
      const open = jest.fn();
      render(<PreviewSettings isMobileLayout={isMobileLayout} onOpenProfiler={open} />);
      fireEvent.click(document.querySelector('[data-cy="preview-settings"]'));
      fireEvent.click(await screen.findByRole('button', { name: 'Profiler' }));
      expect(open).toHaveBeenCalledTimes(1);
      await waitFor(() => expect(screen.queryByRole('button', { name: 'Profiler' })).toBeNull());
    }
  );

  // Break this catches: advertising profiling when the parent has not granted access.
  it('VP-02 omits the action when profiling is unavailable', async () => {
    render(<PreviewSettings isMobileLayout={false} />);
    fireEvent.click(document.querySelector('[data-cy="preview-settings"]'));
    expect(await screen.findByText('Preview settings')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Profiler' })).toBeNull();
  });
  it('close when focus moves into the app frame, as on any outside click', async () => {
    const frame = document.createElement('iframe');
    document.body.appendChild(frame);
    try {
      render(<PreviewSettings isMobileLayout={false} showHeader darkMode={false} />);
      fireEvent.click(document.querySelector('[data-cy="preview-settings"]'));
      expect(await screen.findByText('Preview settings')).toBeInTheDocument();
      frame.focus();
      act(() => {
        window.dispatchEvent(new Event('blur'));
      });
      await waitFor(() => expect(screen.queryByText('Preview settings')).toBeNull());
    } finally {
      frame.remove();
    }
  });
});
