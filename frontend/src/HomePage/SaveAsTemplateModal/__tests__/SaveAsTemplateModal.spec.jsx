import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import SaveAsTemplateModal from '..';
import { trackTemplateEvent } from '../../TemplateLibraryModal/analytics';
import { appsService, authenticationService, customTemplateService } from '@/_services';

jest.mock('@/_services', () => ({
  appsService: { getVersions: jest.fn() },
  customTemplateService: { list: jest.fn(), create: jest.fn(), update: jest.fn() },
  authenticationService: { currentSessionValue: {} },
}));
jest.mock('@/modules/common/helpers/utils', () => ({ fetchEdition: () => 'ee' }));
jest.mock('../../TemplateLibraryModal/analytics', () => ({ trackTemplateEvent: jest.fn() }));
jest.mock('react-hot-toast', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

// jsdom has no ResizeObserver, which the Dialog's scroll area needs
global.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const app = { id: 'app-1', name: 'Sales app' };
const versions = [
  { id: 'v1', name: 'v1' },
  { id: 'v2', name: 'v2', isCurrentEditingVersion: true },
];

const open = async (props = {}) => {
  const closeModal = jest.fn();
  render(<SaveAsTemplateModal show app={app} closeModal={closeModal} {...props} />);
  await waitFor(() => expect(appsService.getVersions).toHaveBeenCalled());
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save template' })).toBeEnabled());
  return closeModal;
};

beforeEach(() => {
  jest.clearAllMocks();
  authenticationService.currentSessionValue = {};
  appsService.getVersions.mockResolvedValue({ versions });
  customTemplateService.list.mockResolvedValue({ custom_templates: [] });
  customTemplateService.create.mockResolvedValue({ id: 't1', warnings: [] });
});

describe('SaveAsTemplateModal saving a new template', () => {
  it('saves the open version under the app name and closes', async () => {
    const closeModal = await open();

    await userEvent.click(screen.getByRole('button', { name: 'Save template' }));

    await waitFor(() =>
      expect(customTemplateService.create).toHaveBeenCalledWith({
        app_id: 'app-1',
        version_id: 'v2',
        name: 'Sales app',
        include_tjdb_schema: true,
      })
    );
    expect(closeModal).toHaveBeenCalled();
  });

  it('records a save_custom_template event without the template name or description', async () => {
    customTemplateService.create.mockResolvedValue({ id: 't1', warnings: ['w'] });
    await open();

    await userEvent.click(screen.getByRole('button', { name: 'Save template' }));

    await waitFor(() =>
      expect(trackTemplateEvent).toHaveBeenCalledWith('save_custom_template', {
        include_tjdb_schema: true,
        has_secret_warnings: true,
      })
    );
  });

  it('sends the description and honours the tables checkbox', async () => {
    await open();

    await userEvent.type(screen.getByLabelText('Description'), 'Weekly numbers');
    await userEvent.click(screen.getByLabelText(/Include ToolJet Database tables/));
    await userEvent.click(screen.getByRole('button', { name: 'Save template' }));

    await waitFor(() =>
      expect(customTemplateService.create).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'Weekly numbers', include_tjdb_schema: false })
      )
    );
  });

  it('cannot be saved without a name', async () => {
    await open();

    await userEvent.clear(screen.getByLabelText('Name'));

    expect(screen.getByRole('button', { name: 'Save template' })).toBeDisabled();
  });

  it('keeps the dialog open and lists secret warnings after a save that found some', async () => {
    customTemplateService.create.mockResolvedValue({
      id: 't1',
      warnings: ['Query "getOrders": "headers" looks like a hard-coded secret'],
    });
    const closeModal = await open();

    await userEvent.click(screen.getByRole('button', { name: 'Save template' }));

    expect(await screen.findByText(/looks like a hard-coded secret/)).toBeInTheDocument();
    expect(closeModal).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(closeModal).toHaveBeenCalled();
  });
});

describe('SaveAsTemplateModal when the template list fails to load', () => {
  it('still opens and saves a new template', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    customTemplateService.list.mockRejectedValue(new Error('404'));
    const closeModal = await open();

    await userEvent.click(screen.getByRole('button', { name: 'Save template' }));

    await waitFor(() => expect(customTemplateService.create).toHaveBeenCalled());
    expect(closeModal).toHaveBeenCalled();
    expect(screen.queryByText('Could not load the app versions.')).not.toBeInTheDocument();
  });
});

describe('SaveAsTemplateModal scope', () => {
  it('has no scope choice, because a template always belongs to the workspace', async () => {
    await open();

    expect(screen.queryByLabelText('Every workspace on this instance')).not.toBeInTheDocument();
    expect(screen.queryByRole('radiogroup', { name: 'Template scope' })).not.toBeInTheDocument();
  });

  it('sends no visibility when saving', async () => {
    await open();

    await userEvent.click(screen.getByRole('button', { name: 'Save template' }));

    await waitFor(() => expect(customTemplateService.create).toHaveBeenCalled());
    expect(customTemplateService.create.mock.calls[0][0]).not.toHaveProperty('visibility');
  });
});

describe('SaveAsTemplateModal updating an existing template', () => {
  it('disables updating when the workspace has no template', async () => {
    await open();

    expect(screen.getByLabelText('Update existing template')).toBeDisabled();
  });

  it('lets any builder pick a template saved by someone else, with the overwrite warning and a confirmation', async () => {
    customTemplateService.list.mockResolvedValue({
      custom_templates: [{ id: 't1', name: 'Old', description: 'Old text', can_manage: false }],
    });
    await open();

    await userEvent.click(screen.getByLabelText('Update existing template'));

    expect(screen.getByText(/replaces the template for everyone/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Replace template' })).toBeDisabled();
  });
});
