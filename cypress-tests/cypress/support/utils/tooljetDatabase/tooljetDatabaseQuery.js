import { tooljetDatabaseSelectors } from 'Selectors/tooljetDatabase/tooljetDatabase';

/**
 * @tjType   tooljetDbQueryOption.select
 * @tjBlock  tooljetDatabase
 * @tjUsage  selectTooljetDbQueryOption(tooljetDatabaseSelectors.queryTableLabel, data.tableName)
 */
export const selectTooljetDbQueryOption = (labelSelector, optionText, index = 0) => {
  cy.get(labelSelector)
    .parent()
    .find(tooljetDatabaseSelectors.queryDropdownToggle)
    .eq(index)
    .click({ force: true });
  cy.get(tooljetDatabaseSelectors.queryDropdownPopover).contains(optionText).click({ force: true });
};

/**
 * @tjType   tooljetDbQuery.configure
 * @tjBlock  tooljetDatabase
 * @tjUsage  chooseTooljetDbTableAndOperation(data.tableName, 'List rows')
 */
export const chooseTooljetDbTableAndOperation = (tableName, operation) => {
  selectTooljetDbQueryOption(tooljetDatabaseSelectors.queryTableLabel, tableName);
  selectTooljetDbQueryOption(tooljetDatabaseSelectors.queryOperationLabel, operation);
};

/**
 * @tjType   tooljetDbCreateRowColumn.set
 * @tjBlock  tooljetDatabase
 * @tjUsage  setTooljetDbCreateRowColumn('name', data.rowValue)
 */
export const setTooljetDbCreateRowColumn = (column, value) => {
  cy.get(tooljetDatabaseSelectors.createRowAddColumnButton).click({ force: true });
  selectTooljetDbQueryOption(tooljetDatabaseSelectors.createRowColumnsLabel, column);
  cy.get(tooljetDatabaseSelectors.columnValueInput).last().click({ force: true }).realType(value, { delay: 50 });
};
