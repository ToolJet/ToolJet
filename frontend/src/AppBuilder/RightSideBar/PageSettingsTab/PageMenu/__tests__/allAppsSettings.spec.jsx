import React from 'react';
import { render, fireEvent, screen, act } from '@testing-library/react';
import { AllAppsSettings, AppScopeControl } from '../AddNewPagePopup';

const allApps = (overrides) => ({
  id: 'p-all',
  type: 'all_apps',
  groupByFolder: false,
  pageGroupId: null,
  ...overrides,
});
// The popup tags its controls with data-cy, like the rest of the page menu.
const byCy = (name) => document.querySelector(`[data-cy="${name}"]`);
const groupByFolderSwitch = () => byCy('all-apps-group-by-folder');

describe('AllAppsSettings', () => {
  it('lets the builder turn Group by folder on and off for a top-level item', () => {
    const onGroupByFolderChange = jest.fn();
    render(<AllAppsSettings page={allApps()} onGroupByFolderChange={onGroupByFolderChange} />);

    expect(groupByFolderSwitch()).toBeEnabled();
    expect(groupByFolderSwitch()).not.toBeChecked();
    fireEvent.click(groupByFolderSwitch());

    expect(onGroupByFolderChange).toHaveBeenCalledWith(true);
    expect(byCy('all-apps-group-by-folder-hint')).toBeNull();
  });

  it('shows the saved Group by folder choice', () => {
    render(<AllAppsSettings page={allApps({ groupByFolder: true })} onGroupByFolderChange={jest.fn()} />);

    expect(groupByFolderSwitch()).toBeChecked();
  });

  it('shows Group by folder as off and explains why when the item sits inside a nav group', () => {
    render(
      <AllAppsSettings page={allApps({ groupByFolder: true, pageGroupId: 'g-1' })} onGroupByFolderChange={jest.fn()} />
    );

    expect(groupByFolderSwitch()).toBeDisabled();
    expect(groupByFolderSwitch()).not.toBeChecked();
    expect(byCy('all-apps-group-by-folder-hint')).toHaveTextContent("Folders can't be grouped inside a nav group");
  });

  // Visitors outside the workspace get no folder data, so folder settings cannot apply to them.
  it.each([
    ['grouping off', allApps()],
    ['grouping on', allApps({ groupByFolder: true })],
  ])(
    'notes on hover of the dotted Group by folder label that visitors outside the workspace see a flat list (%s)',
    async (_label, page) => {
      render(<AllAppsSettings page={page} onGroupByFolderChange={jest.fn()} />);

      const label = screen.getByText('Group by folder');
      expect(label).toHaveStyle({ textDecorationStyle: 'dashed' });
      expect(byCy('all-apps-public-visitor-note-text')).toBeNull();
      // The inspector tooltip opens after a 250ms delay.
      await act(async () => {
        fireEvent.mouseOver(label);
        await new Promise((resolve) => setTimeout(resolve, 400));
      });

      const note = byCy('all-apps-public-visitor-note-text');
      expect(note).toHaveTextContent('flat list');
      expect(note).toHaveTextContent('app.folder_name');
      expect(note).toHaveTextContent('Signed-in members');
    }
  );
});

describe('AppScopeControl', () => {
  const option = (label) => screen.getByRole('radio', { name: label });

  it('shows Single app selected for a saved app link', () => {
    render(<AppScopeControl scope="app" allReleasedAppsTaken={false} onChange={jest.fn()} />);

    expect(option('Single app')).toHaveAttribute('data-state', 'on');
    expect(option('All released apps')).toHaveAttribute('data-state', 'off');
    expect(byCy('app-nav-item-scope-hint')).toBeNull();
  });

  it('shows All released apps selected for a saved all_apps item, with the access note', () => {
    render(<AppScopeControl scope="all_apps" allReleasedAppsTaken={false} onChange={jest.fn()} />);

    expect(option('All released apps')).toHaveAttribute('data-state', 'on');
    expect(byCy('app-nav-item-scope-hint')).toHaveTextContent('Each user sees only the released apps they can open.');
  });

  it('switches scope when the builder picks the other option', () => {
    const onChange = jest.fn();
    render(<AppScopeControl scope="app" allReleasedAppsTaken={false} onChange={onChange} />);

    fireEvent.click(option('All released apps'));
    expect(onChange).toHaveBeenCalledWith('all_apps');
  });

  it('disables All released apps when another item in the app already has it', () => {
    const onChange = jest.fn();
    render(<AppScopeControl scope="app" allReleasedAppsTaken onChange={onChange} />);

    expect(option('All released apps')).toBeDisabled();
    expect(option('All released apps')).toHaveClass('data-[disabled]:tw-opacity-50');
    expect(option('Single app')).toBeEnabled();
    expect(byCy('app-nav-item-scope-hint')).toHaveTextContent('This app already has an All released apps item.');
  });

  it('explains on hover why All released apps is disabled', async () => {
    render(<AppScopeControl scope="app" allReleasedAppsTaken onChange={jest.fn()} />);

    fireEvent.mouseOver(byCy('app-nav-item-scope-all_apps'));

    expect(await screen.findByRole('tooltip')).toHaveTextContent('An app can have only one.');
  });

  it('shows no tooltip on an option the builder can pick', async () => {
    render(<AppScopeControl scope="app" allReleasedAppsTaken={false} onChange={jest.fn()} />);

    fireEvent.mouseOver(byCy('app-nav-item-scope-all_apps'));

    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(screen.queryByRole('tooltip')).toBeNull();
  });
});
