import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import PreviewSettings from '../PreviewSettings';

jest.mock('@/AppBuilder/_stores/store', () => {
  const state = {
    setShowUndoRedoBtn: () => {},
    editingVersion: null,
    selectedVersion: null,
    // Read by the View as chip in the preview bar.
    appStore: { modules: { canvas: {} } },
    viewAs: null,
  };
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

  // QA 2026-11-30: in the mobile layout, picking someone in View as made the drawer jerk. The bar's Navbar parts were
  // inline `as` components, a new type on every render, so each re-render remounted the drawer and replayed its slide.
  it('keep the mobile bar mounted across re-renders', () => {
    // The drawer reads breakpoints through matchMedia, which jsdom lacks.
    window.matchMedia = (media) => ({ matches: false, media, addListener() {}, removeListener() {} });
    try {
      const { rerender } = render(<PreviewSettings isMobileLayout showHeader darkMode={false} />);
      const bar = document.querySelector('.released-version-no-header-mbl-preview');

      rerender(<PreviewSettings isMobileLayout showHeader darkMode={false} />);

      expect(bar).not.toBeNull();
      expect(document.querySelector('.released-version-no-header-mbl-preview')).toBe(bar);
    } finally {
      delete window.matchMedia;
    }
  });
});
