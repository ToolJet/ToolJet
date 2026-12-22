/**
 * Editing a Single app nav item: choosing a target app from "Select app" must show that app
 * straight away, not only after choosing it a second time.
 */
import '@/test/setupMsw';
import React from 'react';
import { render, act, fireEvent, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/msw/server';
import useStore from '@/AppBuilder/_stores/store';
import { AddEditPagePopup } from '../../AddNewPagePopup';
import { PageMenuItem } from '../../PageMenuItem';

const state = () => useStore.getState();
const hop = () => new Promise((resolve) => setTimeout(resolve, 0));
async function settle() {
  for (let i = 0; i < 5; i++) await hop();
}

const addableApps = [
  { id: 'a-payroll', name: 'Payroll', slug: 'payroll', co_relation_id: 'co-payroll', current_version_id: 'v-1' },
  {
    id: 'a-incidents',
    name: 'Incidents',
    slug: 'incidents',
    co_relation_id: 'co-incidents',
    current_version_id: 'v-2',
  },
];

const navItem = {
  id: 'nav-app',
  handle: 'app-1',
  name: 'App 1',
  type: 'app',
  openIn: 'new_tab',
  hidden: false,
  disabled: false,
  components: {},
};

function seedEditing() {
  const s = state();
  s.initializeDependencySlice('canvas');
  s.setPages([{ id: 'home-1', handle: 'home', name: 'Home', type: 'default', components: {} }, navItem], 'canvas');
  s.setCurrentPageId('home-1', 'canvas');
  s.setComponentNameIdMapping('canvas');
  s.initDependencyGraph('canvas');
  s.setApp({ appId: 'app-1', appName: 'Portal', homePageId: 'home-1', slug: 'portal' }, 'canvas');
  s.setCurrentVersionId('version-1');
  s.setEditingPage(state().modules.canvas.pages.find((p) => p.id === 'nav-app'));
  s.setNewPagePopupConfig({ show: true, mode: 'edit', type: 'app' });
}

beforeEach(() => {
  server.use(
    http.get('http://localhost:3000/api/apps/addable', () => HttpResponse.json({ apps: addableApps })),
    http.put('http://localhost:3000/api/v2/apps/:appId/versions/:versionId/pages', () => HttpResponse.json({}))
  );
});

async function chooseApp(container, getByText, name) {
  const input = container.querySelector('.app-select input');
  await act(async () => {
    fireEvent.keyDown(input, { key: 'ArrowDown', keyCode: 40 });
  });
  await act(async () => {
    fireEvent.click(getByText(name));
    await settle();
  });
}

const shownApp = (container) => container.querySelector('.app-select [class*="singleValue"]')?.textContent ?? null;

describe('Select app on a Single app nav item (mode: edit)', () => {
  test('shows the chosen app after the first choice', async () => {
    seedEditing();
    const view = await act(async () => render(<AddEditPagePopup darkMode={false} />));
    await act(async () => {
      await settle();
    });

    await chooseApp(view.container, view.getByText, 'Payroll');

    expect(state().modules.canvas.pages.find((p) => p.id === 'nav-app').targetCorelationId).toBe('co-payroll');
    expect(shownApp(view.container)).toBe('Payroll');
  });

  test('shows the new app when the choice changes', async () => {
    seedEditing();
    const view = await act(async () => render(<AddEditPagePopup darkMode={false} />));
    await act(async () => {
      await settle();
    });

    await chooseApp(view.container, view.getByText, 'Payroll');
    await chooseApp(view.container, view.getByText, 'Incidents');

    expect(shownApp(view.container)).toBe('Incidents');
  });

  test('does not offer the app the item sits in', async () => {
    const self = {
      id: 'app-1',
      name: 'Portal',
      slug: 'portal',
      co_relation_id: 'co-portal',
      current_version_id: 'v-0',
    };
    server.use(
      http.get('http://localhost:3000/api/apps/addable', () => HttpResponse.json({ apps: [self, ...addableApps] }))
    );
    seedEditing();
    const view = await act(async () => render(<AddEditPagePopup darkMode={false} />));
    await act(async () => {
      await settle();
    });

    await act(async () => {
      fireEvent.keyDown(view.container.querySelector('.app-select input'), { key: 'ArrowDown', keyCode: 40 });
    });

    const options = [...view.container.querySelectorAll('.app-select [class*="option"]')].map((o) => o.textContent);
    expect(options).toEqual(expect.arrayContaining(['Payroll', 'Incidents']));
    expect(options).not.toContain('Portal');
  });
});

describe('Select app from the Pages list row (mode: edit)', () => {
  const style = { value: '', isDefault: true };
  // jsdom has no ResizeObserver; the row's overflow tooltip only needs it to exist.
  beforeAll(() => {
    global.ResizeObserver =
      global.ResizeObserver ??
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      };
  });
  // The list renders each row from the store, so a row always gets the latest page.
  const Row = () => {
    const page = useStore((s) => s.modules.canvas.pages.find((p) => p.id === 'nav-app'));
    // The store resets after each test; the list would drop the row then, so do the same.
    return page ? <PageMenuItem page={page} darkMode={false} /> : null;
  };
  // The right panel shows the item's configuration once a row opens it (RightSideBar.jsx).
  const PanelEditor = () => {
    const isOpen = useStore((s) => s.newPagePopupConfig?.show && !!s.editingPage);
    return isOpen ? <AddEditPagePopup darkMode={false} embedded onClose={() => {}} /> : null;
  };

  // The row opens the item in the right panel, beside the list. When the editor was a popup inside
  // the row, choosing an option bubbled to the row's onClick, which reset editingPage to the row's
  // previous page, so the first choice did not show until the second.
  test('shows the chosen app after the first choice', async () => {
    seedEditing();
    state().setEditingPage(null);
    state().setNewPagePopupConfig({ show: false, mode: null, type: null });
    useStore.setState((s) => {
      s.pageSettings = {
        ...(s.pageSettings ?? {}),
        definition: {
          ...(s.pageSettings?.definition ?? {}),
          styles: {
            pillRadius: { value: 6 },
            iconColor: style,
            selectedTextColor: style,
            selectedIconColor: style,
            pillSelectedBackgroundColor: style,
            pillHoverBackgroundColor: style,
            textColor: style,
          },
        },
      };
    });

    // The Pages list row and the right panel's embedded editor, as the editor lays them out.
    const view = await act(async () =>
      render(
        <MemoryRouter>
          <Row />
          <PanelEditor />
        </MemoryRouter>
      )
    );
    await act(async () => {
      fireEvent.click(view.container.querySelector('.page-menu-item'));
      await settle();
    });

    const popup = document.querySelector('#add-new-page-popup');
    await chooseApp(popup, (text) => within(popup).getByText(text), 'Payroll');

    expect(state().modules.canvas.pages.find((p) => p.id === 'nav-app').targetCorelationId).toBe('co-payroll');
    expect(shownApp(document.querySelector('#add-new-page-popup'))).toBe('Payroll');
  });
});
