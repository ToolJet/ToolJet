import React from 'react';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AppSaveAsTemplate from '../AppSaveAsTemplate';

const mockModal = jest.fn(() => <div data-testid="save-modal" />);
jest.mock('@/HomePage/SaveAsTemplateModal', () => ({
  __esModule: true,
  default: (props) => mockModal(props),
}));
jest.mock('@/AppBuilder/_contexts/ModuleContext', () => ({ useModuleContext: () => ({ moduleId: 'canvas' }) }));
jest.mock('@/AppBuilder/_stores/store', () => {
  const state = {
    currentVersionId: 'v-open',
    appStore: { modules: { canvas: { app: { appId: 'app-1', appName: 'Sales app' } } } },
  };
  return { __esModule: true, default: (selector) => selector(state) };
});

describe('AppSaveAsTemplate', () => {
  beforeEach(() => mockModal.mockClear());

  it('opens the save modal for the open app and version', async () => {
    render(<AppSaveAsTemplate darkMode={false} />);
    expect(screen.queryByTestId('save-modal')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Save as template' }));

    expect(screen.getByTestId('save-modal')).toBeInTheDocument();
    expect(mockModal).toHaveBeenLastCalledWith(
      expect.objectContaining({
        show: true,
        defaultVersionId: 'v-open',
        app: expect.objectContaining({ appId: 'app-1', name: 'Sales app' }),
      })
    );
  });

  it('closes the modal again', async () => {
    render(<AppSaveAsTemplate darkMode={false} />);
    await userEvent.click(screen.getByRole('button', { name: 'Save as template' }));

    act(() => mockModal.mock.calls.at(-1)[0].closeModal());

    await screen.findByRole('button', { name: 'Save as template' });
    expect(screen.queryByTestId('save-modal')).not.toBeInTheDocument();
  });
});
