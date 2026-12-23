import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import TemplateDetailsView from '../TemplateDetailsView';
import { toGalleryTemplate } from '../customTemplates';

const custom = toGalleryTemplate({
  id: 'c1',
  name: 'Sales Dashboard',
  description: 'Weekly numbers',
  created_by_name: 'Dana Lee',
  updated_by_name: 'Sam Roy',
  can_manage: true,
  updated_at: '2026-12-01T00:00:00.000Z',
  metadata: { dataSources: ['restapi'], widgets: ['Table'], pages: ['Home'], tables: ['orders'] },
});
const builtIn = { id: 'b1', name: 'Built-in', description: 'Stock', category: 'cat-a', sources: [] };

const renderDetails = (template, props = {}) =>
  render(<TemplateDetailsView template={template} categoryTitle="This workspace" onCreate={jest.fn()} {...props} />);

describe('TemplateDetailsView for a custom template', () => {
  it('lists what the template contains instead of an iframe preview', () => {
    renderDetails(custom);

    expect(document.querySelector('[data-cy="custom-template-preview"]')).not.toBeNull();
    expect(document.querySelector('iframe')).toBeNull();
    expect(screen.getByText('Home')).toBeInTheDocument();
    expect(screen.getByText('Table')).toBeInTheDocument();
    expect(screen.getByText('orders')).toBeInTheDocument();
  });

  it('tags the template with its build mode', () => {
    renderDetails(custom);
    expect(screen.getByText('Visual mode')).toBeInTheDocument();
  });

  it('shows who saved it and who last updated it', () => {
    renderDetails(custom);

    expect(screen.getByText(/Saved by Dana Lee · Updated by Sam Roy/)).toBeInTheDocument();
  });

  it('asks for a second click before deleting', async () => {
    const onDelete = jest.fn();
    renderDetails(custom, { onDelete });

    await userEvent.click(screen.getByRole('button', { name: 'Delete template' }));
    expect(onDelete).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'Confirm delete' }));
    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  it('lets Cancel back out of a delete', async () => {
    const onDelete = jest.fn();
    renderDetails(custom, { onDelete });

    await userEvent.click(screen.getByRole('button', { name: 'Delete template' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(onDelete).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Delete template' })).toBeInTheDocument();
  });

  it('offers no delete when the caller cannot manage the template', () => {
    renderDetails(custom);

    expect(screen.queryByRole('button', { name: 'Delete template' })).not.toBeInTheDocument();
  });
});

describe('TemplateDetailsView for a built-in template', () => {
  it('keeps the iframe preview and never offers delete', () => {
    renderDetails(builtIn);

    expect(document.querySelector('iframe')).not.toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete template' })).not.toBeInTheDocument();
  });
});
