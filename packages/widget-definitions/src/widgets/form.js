export const formConfig = {
  name: 'Form',
  displayName: 'Form',
  description: 'Wrapper for multiple components',
  defaultSize: {
    width: 15,
    height: 450,
  },
  defaultChildren: [
    {
      componentName: 'Text',
      slotName: 'header',
      layout: {
        top: 10,
        left: 1,
        height: 40,
      },
      properties: ['text'],
      accessorKey: 'text',
      styles: ['fontWeight', 'textSize', 'textColor', 'boxShadow', 'verticalAlignment'],
      defaultValue: {
        text: 'Form title',
        textSize: 16,
        textColor: 'var(--cc-primary-text)',
        fontWeight: 'bold',
        boxShadow: '0px 0px 0px 0px #00000090',
        verticalAlignment: 'center',
      },
    },
    {
      componentName: 'Button',
      slotName: 'footer',
      layout: {
        top: 10,
        left: 29,
        height: 40,
        width: 13,
      },
      properties: ['text'],
      defaultValue: {
        text: 'Submit',
        padding: 'none',
      },
    },
  ],
  component: 'Form',
  others: {
    showOnDesktop: { type: 'toggle', displayName: 'Show on desktop' },
    showOnMobile: { type: 'toggle', displayName: 'Show on mobile' },
  },
  properties: {
    showHeader: { type: 'toggle', displayName: 'Header' },
    showFooter: { type: 'toggle', displayName: 'Footer' },
    buttonToSubmit: {
      type: 'select',
      displayName: 'Submit button',
      options: [{ name: 'None', value: 'none' }],
      validation: {
        schema: { type: 'string' },
        defaultValue: 'none',
      },
      conditionallyRender: {
        key: 'advanced',
        value: false,
      },
    },
    generateFormFrom: {
      type: 'dropdownMenu',
      displayName: 'Generate form from',
      options: [
        { name: 'Raw JSON', value: 'rawJson' },
        { name: 'JSON schema', value: 'jsonSchema' },
      ],
      section: 'data',
      validation: { schema: { type: 'union', schemas: [{ type: 'string' }, { type: 'object' }] } },
      newLine: true,
      disableCreateQuery: true,
    },
    JSONData: {
      type: 'code',
      displayName: '',
      conditionallyRender: {
        key: 'generateFormFrom',
        value: 'rawJson',
      },
      section: 'data',
      showLabel: false,
      validation: {
        schema: { type: 'object' },
        defaultValue:
          "{ 'name': 'John Doe', 'age': 35, 'isActive': true, 'dob': '01-01-1990', 'hobbies': ['reading', 'gaming', 'cycling'], 'address': { 'street': '123 Main Street', 'city': 'New York' } }",
      },
    },
    newJsonSchema: {
      type: 'code',
      displayName: '',
      conditionallyRender: {
        key: 'generateFormFrom',
        value: 'jsonSchema',
      },
      section: 'data',
      showLabel: false,
      validation: {
        schema: { type: 'object' },
      },
    },
    fields: {
      type: 'array',
      displayName: 'Table Columns',
    },
    validateOnSubmit: {
      type: 'toggle',
      displayName: 'Validate all fields on submission',
      section: 'additionalActions',
      validation: {
        schema: { type: 'boolean' },
        defaultValue: true,
      },
    },
    resetOnSubmit: {
      type: 'toggle',
      displayName: 'Reset form on submission',
      section: 'additionalActions',
      validation: {
        schema: { type: 'boolean' },
        defaultValue: true,
      },
    },
    registerNestedFields: {
      type: 'toggle',
      displayName: 'Register nested fields',
      section: 'additionalActions',
      validation: {
        schema: { type: 'boolean' },
        defaultValue: true,
      },
    },
    loadingState: {
      type: 'toggle',
      displayName: 'Loading state',
      section: 'additionalActions',
      validation: {
        schema: { type: 'boolean' },
        defaultValue: false,
      },
    },
    dynamicHeight: {
      type: 'toggle',
      displayName: 'Dynamic height',
      validation: {
        schema: { type: 'boolean' },
        defaultValue: false,
      },
      section: 'additionalActions',
    },
    advanced: {
      type: 'toggle',
      displayName: ' Use custom schema',
      section: 'deprecated',
    },
    JSONSchema: {
      type: 'code',
      displayName: 'JSON Schema',
      section: 'deprecated',
      conditionallyRender: {
        key: 'advanced',
        value: true,
      },
    },
    headerHeight: {
      type: 'numberInput',
      displayName: 'Header height',
      isHidden: true,
      validation: { schema: { type: 'union', schemas: [{ type: 'string' }, { type: 'number' }] }, defaultValue: 80 },
    },
    canvasHeight: {
      type: 'numberInput',
      displayName: 'Canvas height',
      isHidden: true,
      validation: { schema: { type: 'union', schemas: [{ type: 'string' }, { type: 'number' }] }, defaultValue: 80 },
    },
    footerHeight: {
      type: 'numberInput',
      displayName: 'Footer height',
      isHidden: true,
      validation: { schema: { type: 'union', schemas: [{ type: 'string' }, { type: 'number' }] }, defaultValue: 80 },
    },
    visibility: {
      type: 'toggle',
      displayName: 'Visibility',
      section: 'additionalActions',
      validation: {
        schema: { type: 'boolean' },
        defaultValue: true,
      },
    },

    collapseWhenHidden: {
      type: 'toggle',
      displayName: 'Collapse when hidden',
      validation: { schema: { type: 'boolean' }, defaultValue: false },
      section: 'additionalActions',
    },
    disabledState: {
      type: 'toggle',
      displayName: 'Disable',
      section: 'additionalActions',
      validation: {
        schema: { type: 'boolean' },
        defaultValue: false,
      },
    },
    tooltipFormat: {
      type: 'switch',
      displayName: 'Tooltip',
      options: [
        { displayName: 'Plain text', value: 'plainText' },
        { displayName: 'Markdown', value: 'markdown' },
        { displayName: 'HTML', value: 'html' },
      ],
      isFxNotRequired: true,
      defaultValue: { value: 'plainText' },
      fullWidth: true,
      newLine: true,
      section: 'additionalActions',
    },
    tooltip: {
      type: 'code',
      displayName: 'Tooltip',
      validation: { schema: { type: 'string' } },
      section: 'additionalActions',
      placeholder: 'Enter tooltip text',
      showLabel: false,
    },
  },
  events: {
    onSubmit: { displayName: 'On submit' },
    onInvalid: { displayName: 'On invalid' },
  },
  styles: {
    headerBackgroundColor: {
      type: 'colorSwatches',
      displayName: 'Background',
      validation: {
        schema: { type: 'string' },
        defaultValue: 'var(--cc-surface1-surface)',
      },
      accordian: 'header',
    },
    headerDividerColor: {
      type: 'colorSwatches',
      displayName: 'Divider',
      validation: {
        schema: { type: 'string' },
        defaultValue: 'var(--cc-weak-border)',
      },
      accordian: 'header',
    },
    backgroundColor: {
      type: 'colorSwatches',
      displayName: 'Background',
      validation: {
        schema: { type: 'string' },
      },
      accordian: 'container',
    },
    footerBackgroundColor: {
      type: 'colorSwatches',
      displayName: 'Background',
      validation: {
        schema: { type: 'string' },
        defaultValue: 'var(--cc-surface1-surface)',
      },
      accordian: 'footer',
    },
    footerDividerColor: {
      type: 'colorSwatches',
      displayName: 'Divider',
      validation: {
        schema: { type: 'string' },
        defaultValue: 'var(--cc-weak-border)',
      },
      accordian: 'footer',
    },
    borderColor: {
      type: 'colorSwatches',
      displayName: 'Border color',
      validation: {
        schema: { type: 'string' },
        defaultValue: 'var(--cc-weak-border)',
      },
      accordian: 'container',
    },
    borderRadius: {
      type: 'code',
      displayName: 'Border radius',
      // A dropdown of the app theme's radii + Custom (this number); the choice is styles.borderRadiusStyle.
      themeTokens: 'borderRadius',
      validation: {
        schema: {
          type: 'union',
          schemas: [{ type: 'string' }, { type: 'number' }],
        },
        defaultValue: 6,
      },
      accordian: 'container',
    },
    // New with theme styles: Form had no shadow, so the default is none and saved forms look the same.
    boxShadow: {
      type: 'boxShadow',
      displayName: 'Box shadow',
      // A dropdown of the app theme's shadows + Custom (this shadow); the choice is styles.boxShadowStyle.
      themeTokens: 'shadows',
      validation: { schema: { type: 'union', schemas: [{ type: 'string' }, { type: 'number' }] } },
      accordian: 'container',
    },
  },
  exposedVariables: {
    data: {},
    isValid: true,
    isVisible: true,
    isDisabled: false,
    isLoading: false,
  },
  actions: [
    {
      handle: 'submitForm',
      displayName: 'Submit Form',
    },
    {
      handle: 'resetForm',
      displayName: 'Reset Form',
    },
    {
      handle: 'clearForm',
      displayName: 'Clear Form',
    },
    {
      handle: 'setVisibility',
      displayName: 'Set visibility',
      params: [{ handle: 'setVisibility', displayName: 'Set Visibility', defaultValue: '{{true}}', type: 'toggle' }],
    },
    {
      handle: 'setDisable',
      displayName: 'Set Disable',
      params: [{ handle: 'setDisable', displayName: 'Set Disable', defaultValue: '{{false}}', type: 'toggle' }],
    },
    {
      handle: 'setLoading',
      displayName: 'Set Loading',
      params: [{ handle: 'setLoading', displayName: 'Set Loading', defaultValue: '{{false}}', type: 'toggle' }],
    },
  ],
  definition: {
    others: {
      showOnDesktop: { value: '{{true}}' },
      showOnMobile: { value: '{{false}}' },
    },
    properties: {
      loadingState: { value: '{{false}}' },
      dynamicHeight: { value: '{{false}}' },
      advanced: { value: '{{false}}' },
      JSONSchema: {
        value:
          "{{ {title: 'User registration form', properties: {firstname: {type: 'textinput',value: 'Maria',label:'First name', validation:{maxLength:6}, styles: {backgroundColor: '#f6f5ff',textColor: 'black'},},lastname:{type: 'textinput',value: 'Doe', label:'Last name', styles: {backgroundColor: '#f6f5ff',textColor: 'black'},},age:{type:'number', label:'Age'},}, submitButton: {value: 'Submit', styles: {backgroundColor: '#3a433b',borderColor:'#595959'}}} }}",
      },
      newJsonSchema: {
        value:
          "{{ {title: 'User registration form', properties: {firstname: {type: 'textinput',value: 'Maria',label:'First name', validation:{maxLength:6}, styles: {backgroundColor: '#f6f5ff',textColor: 'black'},},lastname:{type: 'textinput',value: 'Doe', label:'Last name', styles: {backgroundColor: '#f6f5ff',textColor: 'black'},},age:{type:'number', label:'Age'},}, submitButton: {value: 'Submit', styles: {backgroundColor: '#3a433b',borderColor:'#595959'}}} }}",
      },
      showHeader: { value: '{{true}}' },
      showFooter: { value: '{{true}}' },
      visibility: { value: '{{true}}' },

      collapseWhenHidden: { value: '{{false}}' },
      disabledState: { value: '{{false}}' },
      headerHeight: { value: 60 },
      footerHeight: { value: 60 },
      validateOnSubmit: { value: '{{true}}' },
      resetOnSubmit: { value: '{{true}}' },
      registerNestedFields: { value: '{{true}}' },
      generateFormFrom: {
        value: '',
      },
      JSONData: {
        value: {},
      },
      tooltipFormat: {
        value: 'plainText',
      },
      tooltip: {
        value: '',
      },
    },
    events: [],
    styles: {
      headerBackgroundColor: { value: 'var(--cc-surface1-surface)' },
      footerBackgroundColor: { value: 'var(--cc-surface1-surface)' },
      backgroundColor: { value: 'var(--cc-surface1-surface)' },
      borderRadius: { value: '6' },
      boxShadow: { value: '0px 0px 0px 0px #00000040' },
      // New drops follow the theme's Large radius and None shadow; a saved widget without these keys keeps its own
      // values (NEW_DROP_ONLY_STYLES in ../utils.js).
      borderRadiusStyle: { value: 'large' },
      boxShadowStyle: { value: 'none' },
      borderColor: { value: 'var(--cc-weak-border)' },
      headerDividerColor: { value: 'var(--cc-weak-border)' },
      footerDividerColor: { value: 'var(--cc-weak-border)' },
    },
  },
};
