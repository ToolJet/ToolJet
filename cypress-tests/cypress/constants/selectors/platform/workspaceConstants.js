import { cyParamName } from "Selectors/common";


export const workspaceConstantsSelectors = {
    workspaceConstantsHelperText: '[data-cy="workspace-constant-helper-text"]',
    emptyStateImage: '[data-cy="empty-state-image"]',
    emptyStateHeader: '[data-cy="empty-state-header"]',
    emptyStateText: '[data-cy="empty-state-text"]',
    addNewConstantButton: '[data-cy="form-add-new-constant-button"]',
    contantFormTitle: '[data-cy="constant-form-title"]',
    addConstantButton: '[data-cy="add-constant-button"]',
    envName: '[data-cy="env-name"]',
    constantsTableNameHeader: '[data-cy="workspace-variable-table-name-header"]',
    constantsTableValueHeader:
        '[data-cy="workspace-variable-table-value-header"]',
    nameInputFiled: '[data-cy="name-input-field"]',
    nameFieldLabel: '[data-cy="name-label"]',
    nameFieldHelperText: '[data-cy="name-info"]',
    typeLabel: '[data-cy="type-label"]',
    globalConstLabel: '[data-cy="global-constants-label"]',
    globalConstHelperText: '[data-cy="global-constants-info"]',
    secretsConstLabel: '[data-cy="secrets-constants-label"]',
    secretsConstHelperText: '[data-cy="secrets-constants-info"]',
    valueLabel: '[data-cy="value-label"]',
    alertInfoText: '[data-cy="alert-info-text"]',
    tableAddNewConstButton: '[data-cy="table-add-new-constant-button"]',
    searchField: '[data-cy="-search-bar"]',
    constantName: (constName) => {
        return `[data-cy="${cyParamName(constName)}-workspace-constant-name"]`;
    },
    constantValue: (constName) => {
        return `[data-cy="${cyParamName(constName)}-workspace-constant-value"]`;
    },
    constEditButton: (constName) => {
        return `[data-cy="${cyParamName(constName)}-edit-button"]`;
    },
    constDeleteButton: (constName) => {
        return `[data-cy="${cyParamName(constName)}-delete-button"]`;
    },
    constHideButton: (constName) => {
        return `[data-cy="${cyParamName(constName)}-constant-visibility"]`;
    },
    constantsType: (type) => {
        return `[data-cy="${cyParamName(type)}-constants-input"]`;
    },
    constantNameInput: '[data-cy="constant-name-input"]',
    nameErrorText: '[data-cy="name-error-text"]',
    createConstantTitle: '[data-cy="create-constant-title"]',
    editConstantTitle: '[data-cy="edit-constant-title"]',
    addEnvironmentButton: '[data-cy="add-environment-button"]',
    addEnvironmentValueButton: (env) => `[data-cy="add-${cyParamName(env)}-environment-button"]`,
    constantSearchInput: '[data-cy="search-input"][aria-label="Search constants"]',
    constantTab: (type) => `[data-cy="${/^secret/i.test(type) ? "secrets" : "global"}-constants-button"]`,
    constantTableRow: (constName) => `[data-cy="${cyParamName(constName)}-row"]`,
    constantEditButton: (constName) => `[data-cy="${cyParamName(constName)}-edit-button"]`,
    constantRevealButton: (constName) => `[data-cy="${cyParamName(constName)}-constant-visibility"]`,
    constantTypeRadio: (kind) => `[data-cy="${/^secret/i.test(kind) ? "secrets" : "global"}-constants-input"]`,
    constantValueInput: (env) => `[data-cy="${cyParamName(env)}-value-input"]`,
  constantValueError: (env) => `[data-cy="${cyParamName(env)}-value-error-text"]`,
    saveConstantButton: '[data-cy="save-constant-button"]',
    deleteConstantButton: '[data-cy="delete-constant-button"]',
    constantRow: (constName) => `[data-cy="${cyParamName(constName)}-select-checkbox"]`,
    constantRowMenuButton: (constName) => `[data-cy="${cyParamName(constName)}-row-menu-button"]`,
    environmentSelect: '[data-cy="header-environment-select"]',
    environmentOption: (env) => `[data-cy="${cyParamName(env)}-list-item"]`,
};
