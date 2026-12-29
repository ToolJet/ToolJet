import React, { useEffect } from 'react';
import { isEqual } from 'lodash';
import { useToolJetDbOperationsContext } from './ToolJetDbOperationsContext';
import { resolveReferences } from '@/AppBuilder/CodeEditor/utils';
import CodeHinter from '@/AppBuilder/CodeEditor';

export const BulkUploadPrimaryKey = () => {
  const {
    columns,
    bulkUpdatePrimaryKey,
    handleBulkUpdateWithPrimaryKeysRowsUpdateOptionChanged,
    handlePrimaryKeyOptionChangedForBulkUpdate,
  } = useToolJetDbOperationsContext();

  useEffect(() => {
    // No columns yet, or none to read (the table isn't here): keep the stored key.
    if (columns.length === 0) return;
    const primaryKeyColumns = columns.filter((column) => column?.isPrimaryKey);
    const primaryKeys = primaryKeyColumns.map((column) => column?.accessor);

    const columnIds = primaryKeyColumns.map((column) => column?.column_id);

    // Opening a query must not save it.
    if (
      isEqual(bulkUpdatePrimaryKey?.primary_key, primaryKeys) &&
      isEqual(bulkUpdatePrimaryKey?.primary_key_ids, columnIds)
    )
      return;
    handlePrimaryKeyOptionChangedForBulkUpdate(primaryKeys, columnIds);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [columns]);

  return (
    <div className="tab-content-wrapper tj-db-field-wrapper mt-2 d-flex flex-column custom-gap-16">
      <div className="field-container d-flex tooljetdb-worflow-operations">
        <label className="form-label flex-shrink-0">Primary key</label>
        <div
          className="field flex-grow-1 minw-400-w-400 px-1"
          style={{ height: '28px', background: 'var(--controls-switch-tag)', borderRadius: '6px' }}
        >
          <input
            type="text"
            value={bulkUpdatePrimaryKey?.primary_key?.join(', ') || ''}
            style={{
              width: '100%',
              height: '100%',
              border: '0',
              color: 'var(--text-placeholder)',
              background: 'transparent',
            }}
            disabled
            placeholder="Column1"
          />
        </div>
      </div>
      <div className="field-container d-flex tooljetdb-worflow-operations">
        <label className="form-label flex-shrink-0" data-cy="">
          Rows to update
        </label>
        <div className="field flex-grow-1 minw-400-w-400">
          <CodeHinter
            type="basic"
            // initialValue={
            //   bulkUpdatePrimaryKey?.rows_update
            //     ? `{{${JSON.stringify(bulkUpdatePrimaryKey?.rows_update ?? [])}}}`
            //     : null
            // }
            initialValue={bulkUpdatePrimaryKey?.rows_update ?? []}
            className="codehinter-plugins"
            placeholder="{{ [ { 'column1': 'value', ... } ] }}"
            onChange={(newValue) => {
              // const [_, __, resolvedValue] = resolveReferences(newValue);
              handleBulkUpdateWithPrimaryKeysRowsUpdateOptionChanged(newValue);
            }}
          />
        </div>
      </div>
    </div>
  );
};
