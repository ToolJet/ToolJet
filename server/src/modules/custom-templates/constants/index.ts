export enum FEATURE_KEY {
  LIST_CUSTOM_TEMPLATES = 'list_custom_templates',
  CREATE_CUSTOM_TEMPLATE = 'create_custom_template',
  UPDATE_CUSTOM_TEMPLATE = 'update_custom_template',
  DELETE_CUSTOM_TEMPLATE = 'delete_custom_template',
  CREATE_APP_FROM_CUSTOM_TEMPLATE = 'create_app_from_custom_template',
  GET_CUSTOM_TEMPLATE_DEFAULT_NAME = 'get_custom_template_default_name',
  LIST_CUSTOM_TEMPLATE_PLUGINS = 'list_custom_template_plugins',
  GET_TEMPLATE_APPLY_MODE = 'get_template_apply_mode',
  APPLY_TEMPLATE_TO_APP = 'apply_template_to_app',
}

export const MAX_CUSTOM_TEMPLATE_NAME_LENGTH = 90;
export const MAX_CUSTOM_TEMPLATE_DESCRIPTION_LENGTH = 1000;
