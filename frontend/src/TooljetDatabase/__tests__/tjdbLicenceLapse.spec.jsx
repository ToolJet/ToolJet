// After a multi-environment licence lapse the server runs Production only: it still lists development
// and staging, flagged `enabled: false`, and marks Production `allow_edit`. TJDB must keep Production
// reachable, lock the other environments, and move a user who was on one to Production.
import '@/test/setupMsw';
import React from 'react';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/msw/server';
import { render, screen, waitFor, act } from '@/test/test-utils';
import userEvent from '@testing-library/user-event';
import { TooljetDatabaseContext } from '@/TooljetDatabase';
import EnvironmentSwitcher from '@/TooljetDatabase/EnvironmentSwitcher';
import MigrationHistoryDrawer from '@/TooljetDatabase/Drawers/MigrationHistoryDrawer';
import ExportCsvModal from '@/TooljetDatabase/ExportCsvModal';
import { useTjdbStore } from '@/TooljetDatabase/_stores/tjdbStore';
import { useLicenseStore } from '@/_stores/licenseStore';

// jsdom has no layout, so focus-trap finds no tabbable node and throws. External adapter, not product logic.
jest.mock(
  'focus-trap-react',
  () =>
    ({ children }) =>
      children
);

const LAPSED_DEVELOPMENT = { id: 'env-development', name: 'development', priority: 1, enabled: false };
const LAPSED_STAGING = { id: 'env-staging', name: 'staging', priority: 2, enabled: false };
const PRODUCTION = {
  id: 'env-production',
  name: 'production',
  priority: 3,
  enabled: true,
  allow_edit: true,
  is_default: true,
};
const LAPSED_ENVIRONMENTS = [LAPSED_DEVELOPMENT, LAPSED_STAGING, PRODUCTION];
// Loaded while still licensed; only the live licence verdict knows about the lapse.
const STALE_ENVIRONMENTS = [
  { ...LAPSED_DEVELOPMENT, enabled: true, allow_edit: true },
  { ...LAPSED_STAGING, enabled: true },
  { ...PRODUCTION, allow_edit: false },
];
const ALL_HAVE_RELATION = LAPSED_ENVIRONMENTS.map((env) => ({ environment_id: env.id, has_relation: true }));

// The sparkle the App Builder's environment toggle puts on a plan-locked environment.
const UPGRADE_ICON = '[data-cy="enterprise-gradient-sm-icon"]';

const serveLapsedLicence = () =>
  server.use(
    http.get('*/license/access', () => HttpResponse.json({ multiEnvironment: false })),
    http.get('*/tooljet-db/organizations/:organizationId/table/:tableId/migrations', () =>
      HttpResponse.json({ result: { migrations: [], environments: [] } })
    )
  );

describe('TJDB after a multi-environment licence lapse', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    act(() => {
      useTjdbStore.getState().actions.resetStore();
      useLicenseStore.setState({ featureAccess: {}, featuresLoaded: false });
    });
  });

  test('should open on Production when the last-viewed environment is no longer enabled', async () => {
    server.use(http.get('*/app-environments', () => HttpResponse.json({ environments: LAPSED_ENVIRONMENTS })));
    window.sessionStorage.setItem('tjdb-selected-environment-id', LAPSED_STAGING.id);

    await act(() => useTjdbStore.getState().actions.loadEnvironments());

    expect(useTjdbStore.getState().selectedEnvironment).toEqual(PRODUCTION);
  });

  test('should lock the disabled environments in the switcher and keep Production selectable', async () => {
    serveLapsedLicence();
    act(() => useTjdbStore.setState({ environments: LAPSED_ENVIRONMENTS, selectedEnvironment: PRODUCTION }));

    render(
      <TooljetDatabaseContext.Provider
        value={{ organizationId: 'org-1', tables: [], setTables: () => {}, selectedTable: {} }}
      >
        <EnvironmentSwitcher />
      </TooljetDatabaseContext.Provider>
    );
    await userEvent.click(screen.getByRole('button', { name: /production/i }));

    const development = await screen.findByRole('button', { name: /development/i });
    const staging = screen.getByRole('button', { name: /staging/i });
    const production = document.querySelector('[data-cy="production-environment-option"]');
    expect(development).toBeDisabled();
    expect(staging).toBeDisabled();
    expect(production).toBeEnabled();
    expect(development.querySelector(UPGRADE_ICON)).toBeInTheDocument();
    expect(production.querySelector(UPGRADE_ICON)).not.toBeInTheDocument();
  });

  test('should hide an admin-disabled environment from the switcher of a licensed workspace', async () => {
    const licensedEnvironments = [
      { ...LAPSED_DEVELOPMENT, enabled: true, allow_edit: true },
      LAPSED_STAGING,
      { ...PRODUCTION, allow_edit: false },
    ];
    serveLapsedLicence();
    act(() => {
      useLicenseStore.setState({
        featureAccess: { multiEnvironment: true, licenseStatus: { isExpired: false, isLicenseValid: true } },
        featuresLoaded: true,
      });
      useTjdbStore.setState({ environments: licensedEnvironments, selectedEnvironment: licensedEnvironments[0] });
    });

    render(
      <TooljetDatabaseContext.Provider
        value={{ organizationId: 'org-1', tables: [], setTables: () => {}, selectedTable: {} }}
      >
        <EnvironmentSwitcher />
      </TooljetDatabaseContext.Provider>
    );
    await userEvent.click(screen.getByRole('button', { name: /development/i }));

    expect(await screen.findByRole('button', { name: /production/i })).toBeEnabled();
    expect(screen.queryByRole('button', { name: /staging/i })).not.toBeInTheDocument();
  });

  test('should list only enabled environments in the CSV export picker', async () => {
    const csvRequests = [];
    serveLapsedLicence();
    server.use(
      http.get('*/tooljet-db/proxy/:tableId', ({ request }) => {
        const environmentId = new URL(request.url).searchParams.get('environment_id');
        if (request.headers.get('accept') === 'text/csv') {
          csvRequests.push(environmentId);
          return new HttpResponse('id\n1\n', { headers: { 'content-type': 'text/csv' } });
        }
        return HttpResponse.json([], { headers: { 'content-range': '0-0/3' } });
      })
    );
    window.URL.createObjectURL = jest.fn(() => 'blob:csv');
    window.URL.revokeObjectURL = jest.fn();
    act(() => useTjdbStore.setState({ environments: LAPSED_ENVIRONMENTS, selectedEnvironment: PRODUCTION }));

    render(
      <ExportCsvModal
        show
        tableName="orders"
        tableId="table-1"
        organizationId="org-1"
        environments={LAPSED_ENVIRONMENTS}
        relationsByEnvironment={ALL_HAVE_RELATION}
        onCancel={() => {}}
      />
    );

    const production = await screen.findByRole('radio', { name: /production/ });
    expect(screen.queryByRole('radio', { name: /staging/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: /development/ })).not.toBeInTheDocument();
    await userEvent.click(production);
    await userEvent.click(screen.getByRole('button', { name: /export as csv/i }));

    await waitFor(() => expect(csvRequests).toEqual([PRODUCTION.id]));
  });

  test('migration history drawer lists only the enabled environments', async () => {
    serveLapsedLicence();
    act(() => useTjdbStore.setState({ environments: LAPSED_ENVIRONMENTS, selectedEnvironment: PRODUCTION }));

    render(
      <MigrationHistoryDrawer
        isOpen
        onClose={() => {}}
        migrations={[]}
        environments={[]}
        allEnvironments={LAPSED_ENVIRONMENTS}
        relationsByEnvironment={ALL_HAVE_RELATION}
        organizationId="org-1"
        selectedTable={{ id: 'table-1', table_name: 'orders' }}
        refetchMigrations={() => {}}
      />
    );

    await waitFor(() => expect(useLicenseStore.getState().featuresLoaded).toBe(true));
    expect(screen.getByRole('button', { name: 'Production' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Development' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Staging' })).not.toBeInTheDocument();
  });

  describe('migration history drawer when the environment list is stale', () => {
    test('should keep the Production tab usable and lock the others', async () => {
      const allEnvironments = STALE_ENVIRONMENTS;
      serveLapsedLicence();
      act(() => useTjdbStore.setState({ environments: allEnvironments, selectedEnvironment: allEnvironments[0] }));

      render(
        <MigrationHistoryDrawer
          isOpen
          onClose={() => {}}
          migrations={[]}
          environments={[]}
          allEnvironments={allEnvironments}
          relationsByEnvironment={ALL_HAVE_RELATION}
          organizationId="org-1"
          selectedTable={{ id: 'table-1', table_name: 'orders' }}
          refetchMigrations={() => {}}
        />
      );

      // The licence verdict arrives after open; wait for it before judging either tab.
      await waitFor(() => expect(useLicenseStore.getState().featuresLoaded).toBe(true));
      const development = screen.getByRole('button', { name: 'Development' });
      const production = screen.getByRole('button', { name: 'Production' });
      expect(development).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Staging' })).toBeDisabled();
      expect(production).toBeEnabled();
      expect(development.querySelector(UPGRADE_ICON)).toBeInTheDocument();
      expect(production.querySelector(UPGRADE_ICON)).not.toBeInTheDocument();
    });
  });
});
