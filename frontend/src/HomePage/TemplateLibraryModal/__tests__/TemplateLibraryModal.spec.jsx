import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import TemplateLibraryModal from '../TemplateLibraryModal';
import { customTemplateService, libraryAppService } from '@/_services';

jest.mock('@/_services', () => ({
  libraryAppService: { templateManifests: jest.fn() },
  customTemplateService: { list: jest.fn(), remove: jest.fn() },
  authenticationService: {},
}));
jest.mock('@/_stores/workspaceBranchesStore', () => ({
  useWorkspaceBranchesStore: (selector) => selector({ currentBranch: null, orgGitConfig: null }),
}));
jest.mock('../analytics', () => ({ trackTemplateEvent: jest.fn() }));

const builtIn = {
  template_app_manifests: [
    { id: 'b1', name: 'Inventory tracker', description: 'Stock', category: 'cat-a', sources: [] },
  ],
  categories: { 'cat-a': 'Cat A' },
};
const customRow = {
  id: 'c1',
  name: 'Sales Dashboard',
  description: 'Weekly numbers',
  visibility: 'workspace',
  can_manage: false,
  metadata: { dataSources: [], widgets: [], pages: ['Home'], tables: [] },
};

const open = () =>
  render(<TemplateLibraryModal show onCloseButtonClick={jest.fn()} openCreateAppFromTemplateModal={jest.fn()} />);

// jsdom has no ResizeObserver, which the Dialog's scroll area needs
global.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

beforeEach(() => {
  libraryAppService.templateManifests.mockResolvedValue(builtIn);
});

describe('TemplateLibraryModal with custom templates', () => {
  it('shows custom templates next to built-in ones, under their own Custom template filter group', async () => {
    customTemplateService.list.mockResolvedValue({ custom_templates: [customRow] });
    open();

    expect(await screen.findByText('Sales Dashboard')).toBeInTheDocument();
    expect(screen.getByText('Inventory tracker')).toBeInTheDocument();
    expect(screen.getByText('Custom template')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'This workspace' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Instance' })).toBeInTheDocument();
    // They have no category, so they add nothing to the Category group
    expect(screen.queryByRole('checkbox', { name: 'Instance templates' })).not.toBeInTheDocument();
  });

  it('lists Category first, then Custom template, then Data source', async () => {
    customTemplateService.list.mockResolvedValue({ custom_templates: [customRow] });
    open();
    await screen.findByText('Sales Dashboard');

    const order = ['Category', 'Custom template', 'Data source'].map((title) =>
      screen.getByRole('heading', { name: title })
    );

    order.slice(1).forEach((heading, i) => {
      expect(order[i].compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });
  });

  it('hides the Custom template group when there are no custom templates', async () => {
    customTemplateService.list.mockResolvedValue({ custom_templates: [] });
    open();
    await screen.findByText('Inventory tracker');

    expect(screen.queryByText('Custom template')).not.toBeInTheDocument();
  });

  it('filters down to custom templates through the This workspace option', async () => {
    customTemplateService.list.mockResolvedValue({ custom_templates: [customRow] });
    open();
    await screen.findByText('Sales Dashboard');

    await userEvent.click(screen.getByRole('checkbox', { name: 'This workspace' }));

    expect(screen.getByText('Sales Dashboard')).toBeInTheDocument();
    expect(screen.queryByText('Inventory tracker')).not.toBeInTheDocument();
  });

  it('still shows built-in templates when custom templates fail to load', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    customTemplateService.list.mockRejectedValue(new Error('boom'));
    open();

    expect(await screen.findByText('Inventory tracker')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Could not load templates')).not.toBeInTheDocument());
  });
});
