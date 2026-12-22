import React, { useContext, useEffect, useRef, useState } from 'react';
import cx from 'classnames';
import { capitalize, truncate } from 'lodash';
import { Overlay, Popover } from 'react-bootstrap';
import { IconChevronRight } from '@tabler/icons-react';
import { TooljetDatabaseContext } from '../context';
import { tooljetDatabaseService } from '@/_services';
import { useTjdbStore, useTjdbActions } from '../_stores/tjdbStore';
import { useLicenseStore } from '@/_stores/licenseStore';
import { isMultiEnvLicenseInvalid, getMultiEnvLicenseLockMessage } from '@/_helpers/multiEnvLicense';
import SolidIcon from '@/_ui/Icon/SolidIcons';
import { ToolTip } from '@/_components/ToolTip';
import './styles.scss';
import { History } from 'lucide-react';
import MigrationHistoryDrawer from '../Drawers/MigrationHistoryDrawer';
import { envHasRelation, formatMigrationNumber, isEnvironmentLocked, TABLE_ABSENT_TOOLTIP } from '../constants';

/**
 * Per-environment status for the currently open table, derived from two backend shapes:
 * - `tables` (view_tables, context) gives `has_relation`/`baseline_error` per environment for every
 *   table - used here for the gray "no relation" state.
 * - `getTableMigrations` (per table) gives the full migration chain plus, per environment, which of
 *   those are confirmed applied - used for the last-applied-migration-name badge and the blue/orange
 *   split.
 * Never conflate `baseline_error` with "no relation" (see H8 plan) - a table with baseline_error
 * still has a relation and is editable, so it's excluded from the gray predicate on purpose.
 *
 * No table open (`hasTableContext` false, e.g. the table list view): nothing to report per
 * environment yet, so only the selected row reads as blue - every other row is a neutral gray, not
 * a real "no relation" signal.
 */
const lastAppliedMigrationName = (migrations, appliedMigrationIds) => {
  if (!appliedMigrationIds?.length) return null;
  // `migrations` is sequence-ASC (server: `order: { sequence: 'ASC', id: 'ASC' }`), so the last
  // entry whose id is in the applied set is the most recently applied one.
  for (let i = migrations.length - 1; i >= 0; i--) {
    if (appliedMigrationIds.includes(migrations[i].id)) {
      return migrations[i].name || formatMigrationNumber(migrations[i].migration_number);
    }
  }
  return null;
};

const deriveEnvironmentStatus = (isSelected, hasTableContext, hasRelation, migrationState, chainLength, migrations) => {
  if (!hasTableContext) return { dot: isSelected ? 'synced' : 'absent', lastMigrationName: null };
  if (!hasRelation) return { dot: 'absent', lastMigrationName: null };
  const appliedCount = migrationState?.applied_migration_ids?.length ?? 0;
  const isBehind = chainLength > 0 && appliedCount < chainLength;
  const lastMigrationName = lastAppliedMigrationName(migrations, migrationState?.applied_migration_ids);
  return { dot: isBehind ? 'behind' : 'synced', lastMigrationName };
};

const EnvironmentSwitcher = () => {
  const { organizationId, tables, setTables, selectedTable, tablesLoaded } = useContext(TooljetDatabaseContext);
  const environments = useTjdbStore((state) => state.environments);
  const selectedEnvironment = useTjdbStore((state) => state.selectedEnvironment);
  const migrationsVersion = useTjdbStore((state) => state.migrationsVersion);
  const { switchEnvironment } = useTjdbActions();
  const featureAccess = useLicenseStore((state) => state.featureAccess);
  const [isOpen, setIsOpen] = useState(false);
  const [tableMigrations, setTableMigrations] = useState(null);
  const [isHistoryDrawerOpen, setIsHistoryDrawerOpen] = useState(false);
  const buttonRef = useRef(null);
  // Tracks the org/table pair the last fetch was for, so a migrationsVersion bump (which shares the
  // same effect) can refetch without blanking tableMigrations - only an actual table/org change does.
  const tableKeyRef = useRef(null);

  // Re-fetches the org's tables (with their per-environment has_relation) - a promote creates a
  // relation in a new environment, and that has to actually be re-read, not inferred client-side.
  const refetchTables = React.useCallback(() => {
    if (!organizationId) return Promise.resolve();
    return tooljetDatabaseService.findAll(organizationId).then(({ data, error }) => {
      if (error) return;
      // Stored at once, not just through the context: the next schema read looks its table name up there.
      useTjdbStore.getState().actions.setTables(data?.result ?? []);
      setTables(data?.result ?? []);
    });
  }, [organizationId, setTables]);

  const fetchTableMigrations = React.useCallback(() => {
    if (!organizationId || !selectedTable?.id) {
      setTableMigrations(null);
      return;
    }
    tooljetDatabaseService.getTableMigrations(organizationId, selectedTable.id).then(({ data, error }) => {
      if (error) return;
      setTableMigrations(data?.result ?? null);
    });
  }, [organizationId, selectedTable?.id]);

  useEffect(() => {
    const tableKey = `${organizationId ?? ''}:${selectedTable?.id ?? ''}`;
    if (tableKeyRef.current !== tableKey) {
      setTableMigrations(null);
      tableKeyRef.current = tableKey;
    }
    fetchTableMigrations();
    // migrationsVersion is intentionally not a fetchTableMigrations dep - it only drives this effect,
    // it must not recreate the callback identity.
  }, [fetchTableMigrations, migrationsVersion]);

  // A rename changes which name each environment answers to, so re-read the list after any migration.
  useEffect(() => {
    if (migrationsVersion) refetchTables();
  }, [migrationsVersion, refetchTables]);

  if (environments.length <= 1 || !selectedEnvironment) return null;

  const hasTableContext = !!selectedTable?.id;
  // A workspace with no tables has nothing to switch between. Only on Development though: Create table
  // is disabled elsewhere, so on another environment the pill is the way back to Development.
  if (tablesLoaded && tables.length === 0 && selectedEnvironment.priority === 1) return null;
  const relationsByEnvironment = tables?.find((table) => table.id === selectedTable?.id)?.environments ?? [];
  const migrations = tableMigrations?.migrations ?? [];
  const chainLength = migrations.length;

  const statusFor = (environment) => {
    const isSelected = environment.id === selectedEnvironment.id;
    const hasRelation = envHasRelation(relationsByEnvironment, environment.id);
    const migrationState = tableMigrations?.environments?.find((e) => e.environment_id === environment.id);
    return {
      ...deriveEnvironmentStatus(isSelected, hasTableContext, hasRelation, migrationState, chainLength, migrations),
      hasRelation,
    };
  };

  const selectedStatus = statusFor(selectedEnvironment);

  const openMigrationHistory = () => {
    setIsOpen(false);
    setIsHistoryDrawerOpen(true);
  };

  return (
    <div className="tjdb-environment-switcher d-flex align-items-center gap-2">
      <button
        ref={buttonRef}
        className={cx('btn tjdb-environment-switcher__button', { opened: isOpen })}
        onClick={() => setIsOpen((prev) => !prev)}
        data-cy="tjdb-environment-switcher-button"
      >
        <div className={cx('tjdb-environment-switcher__dot', selectedStatus.dot)} />
        {selectedStatus.lastMigrationName && (
          <span className="tjdb-environment-switcher__badge" title={selectedStatus.lastMigrationName}>
            {truncate(selectedStatus.lastMigrationName, { length: 30 })}
          </span>
        )}
        <div className="tjdb-environment-switcher__divider" />
        <span className="tjdb-environment-switcher__name" data-cy={`${selectedEnvironment.name}-environment-name`}>
          {capitalize(selectedEnvironment.name)}
        </span>
      </button>

      {hasTableContext && (
        <button
          className="btn tjdb-environment-switcher__history-button"
          onClick={openMigrationHistory}
          title="Migration history"
          data-cy="tjdb-migration-history-button"
        >
          <History width="16" height="16" className="tw-text-icon-strong" />
        </button>
      )}

      <Overlay
        show={isOpen}
        target={buttonRef.current}
        placement="bottom-end"
        rootClose
        onHide={() => setIsOpen(false)}
        popperConfig={{
          modifiers: [
            { name: 'preventOverflow', options: { boundary: 'viewport', padding: 8 } },
            { name: 'offset', options: { offset: [0, 4] } },
          ],
        }}
      >
        {(overlayProps) => (
          <Popover {...overlayProps} className="tjdb-environment-switcher__popover">
            <Popover.Body>
              {environments.map((environment) => {
                const isSelected = environment.id === selectedEnvironment.id;
                const status = statusFor(environment);
                const locked = !isSelected && isEnvironmentLocked(environment, isMultiEnvLicenseInvalid(featureAccess));
                const disabled = locked || (hasTableContext && !status.hasRelation && !isSelected);
                const row = (
                  <button
                    key={environment.id}
                    className={cx('tjdb-environment-switcher__row', { disabled })}
                    disabled={disabled}
                    onClick={() => {
                      switchEnvironment(environment);
                      setIsOpen(false);
                    }}
                    data-cy={`${environment.name}-environment-option`}
                  >
                    <span className="tjdb-environment-switcher__row-check">
                      {isSelected && <SolidIcon name="check2" width="16" height="16" fill="var(--indigo9)" />}
                    </span>
                    <span className="tjdb-environment-switcher__row-content">
                      <span className="tjdb-environment-switcher__row-dot-wrap">
                        <div className={cx('tjdb-environment-switcher__dot', status.dot)} />
                      </span>
                      <span className="tjdb-environment-switcher__row-name">{capitalize(environment.name)}</span>
                      {locked && (
                        <SolidIcon className="tjdb-environment-switcher__row-upgrade-icon" name="enterprisesmall" />
                      )}
                    </span>
                    {status.lastMigrationName && (
                      <span className="tjdb-environment-switcher__row-badge" title={status.lastMigrationName}>
                        {truncate(status.lastMigrationName, { length: 30 })}
                      </span>
                    )}
                  </button>
                );
                if (!disabled) return row;
                return (
                  <ToolTip
                    key={environment.id}
                    message={locked ? getMultiEnvLicenseLockMessage(featureAccess) : TABLE_ABSENT_TOOLTIP}
                    placement="left"
                    show
                  >
                    <div>{row}</div>
                  </ToolTip>
                );
              })}
              <button className="tjdb-environment-switcher__footer" onClick={openMigrationHistory}>
                View migration history
                <IconChevronRight size={12} stroke={1.75} />
              </button>
            </Popover.Body>
          </Popover>
        )}
      </Overlay>

      <MigrationHistoryDrawer
        isOpen={isHistoryDrawerOpen}
        onClose={() => setIsHistoryDrawerOpen(false)}
        migrations={migrations}
        environments={tableMigrations?.environments ?? []}
        allEnvironments={environments}
        relationsByEnvironment={relationsByEnvironment}
        organizationId={organizationId}
        selectedTable={selectedTable}
        refetchMigrations={fetchTableMigrations}
        refetchTables={refetchTables}
      />
    </div>
  );
};

export default EnvironmentSwitcher;
