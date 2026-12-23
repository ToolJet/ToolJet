export const dropdownV2Config = {
  name: 'Dropdown',
  displayName: 'Dropdown',
  description: 'Single item selector',
  defaultSize: {
    width: 10,
    height: 40,
  },
  component: 'DropdownV2',
  others: {
    showOnDesktop: { type: 'toggle', displayName: 'Show on desktop' },
    showOnMobile: { type: 'toggle', displayName: 'Show on mobile' },
  },
  validation: {
    mandatory: { type: 'toggle', displayName: 'Make this field mandatory' },
    customRule: {
      type: 'code',
      displayName: 'Custom validation',
      placeholder: `{{components.text2.text=='yes'&&'valid'}}`,
    },
  },
  properties: {
    label: {
      type: 'code',
      displayName: 'Label',
      validation: {
        schema: { type: 'string' },
        defaultValue: 'Select',
      },
      accordian: 'Data',
    },
    placeholder: {
      type: 'code',
      displayName: 'Placeholder',
      validation: {
        schema: { type: 'string' },
        defaultValue: 'Select an option',
      },
      accordian: 'Data',
    },
    advanced: {
      type: 'toggle',
      displayName: 'Dynamic options',
      validation: {
        schema: { type: 'boolean' },
      },
      accordian: 'Options',
    },
    schema: {
      type: 'code',
      displayName: 'Schema',
      conditionallyRender: {
        key: 'advanced',
        value: true,
      },
      accordian: 'Options',
    },
    optionsLoadingState: {
      type: 'toggle',
      displayName: 'Options loading state',
      validation: {
        schema: { type: 'boolean' },
      },
      accordian: 'Options',
    },
    sort: {
      type: 'switch',
      displayName: 'Sort options',
      validation: { schema: { type: 'string' }, defaultValue: 'none' },
      options: [
        { displayName: 'None', value: 'none' },
        { displayName: 'a-z', value: 'asc' },
        { displayName: 'z-a', value: 'desc' },
      ],
      accordian: 'Options',
      isFxNotRequired: true,
    },
    showClearBtn: {
      type: 'toggle',
      displayName: 'Show clear selection button',
      validation: { schema: { type: 'boolean' }, defaultValue: true },
      section: 'additionalActions',
    },
    showSearchInput: {
      type: 'toggle',
      displayName: 'Show search in options',
      validation: { schema: { type: 'boolean' }, defaultValue: true },
      section: 'additionalActions',
    },
    serverSideSearch: {
      type: 'clientServerSwitch',
      displayName: 'Search type',
      options: [
        { displayName: 'Client side', value: 'clientSide' },
        { displayName: 'Server side', value: 'serverSide' },
      ],
      validation: { schema: { type: 'boolean' }, defaultValue: false },
      section: 'additionalActions',
      conditionallyRender: {
        key: 'showSearchInput',
        value: true,
      },
    },
    loadingState: {
      type: 'toggle',
      displayName: 'Loading state',
      validation: { schema: { type: 'boolean' }, defaultValue: true },
      section: 'additionalActions',
    },
    visibility: {
      type: 'toggle',
      displayName: 'Visibility',
      validation: { schema: { type: 'boolean' }, defaultValue: true },

      section: 'additionalActions',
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
      validation: { schema: { type: 'boolean' }, defaultValue: true },
      section: 'additionalActions',
    },
    readOnlyState: {
      type: 'toggle',
      displayName: 'Read-only',
      validation: { schema: { type: 'boolean' }, defaultValue: false },
      section: 'additionalActions',
    },
    // Renders first in the Additional Actions section. Its displayName is the
    // visible "Tooltip" label for the whole pair; the `tooltip` code field below
    // hides its own label via showLabel:false so we don't get a duplicate.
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
      newLine: true, // render the switch on its own line below the "Tooltip" label
      section: 'additionalActions',
    },
    tooltip: {
      type: 'code',
      displayName: 'Tooltip',
      validation: {
        schema: { type: 'string' },
        defaultValue: 'Enter tooltip text',
      },
      section: 'additionalActions',
      placeholder: 'Enter tooltip text',
      showLabel: false,
    },
  },
  events: {
    onSelect: { displayName: 'On select' },
    onSearchTextChanged: { displayName: 'On search text changed' },
    onFocus: { displayName: 'On focus' },
    onBlur: { displayName: 'On blur' },
  },
  styles: {
    labelColor: {
      type: 'colorSwatches',
      displayName: 'Color',
      validation: { schema: { type: 'string' }, defaultValue: 'var(--cc-primary-text)' },
      accordian: 'label',
    },
    labelFontSize: {
      type: 'numberInput',
      displayName: 'Size',
      validation: { schema: { type: 'number' }, defaultValue: 12 },
      accordian: 'label',
    },
    alignment: {
      type: 'switch',
      displayName: 'Alignment',
      validation: { schema: { type: 'string' }, defaultValue: 'side' },
      options: [
        { displayName: 'Side', value: 'side' },
        { displayName: 'Top', value: 'top' },
      ],
      accordian: 'label',
    },
    direction: {
      type: 'switch',
      displayName: 'Direction',
      validation: { schema: { type: 'string' }, defaultValue: 'left' },
      showLabel: false,
      isIcon: true,
      options: [
        { displayName: 'alignleftinspector', value: 'left', iconName: 'alignleftinspector' },
        { displayName: 'alignrightinspector', value: 'right', iconName: 'alignrightinspector' },
      ],
      accordian: 'label',
      isFxNotRequired: true,
    },
    auto: {
      type: 'checkbox',
      displayName: 'Width',
      validation: { schema: { type: 'boolean' }, defaultValue: true },
      accordian: 'label',
      conditionallyRender: {
        key: 'alignment',
        value: 'side',
      },
      isFxNotRequired: true,
    },
    labelWidth: {
      type: 'slider',
      showLabel: false,
      accordian: 'label',
      conditionallyRender: [
        {
          key: 'alignment',
          value: 'side',
        },
        {
          key: 'auto',
          value: false,
        },
      ],
      isFxNotRequired: true,
    },
    widthType: {
      type: 'select',
      showLabel: false,
      options: [
        { name: 'Of the Component', value: 'ofComponent' },
        { name: 'Of the Field', value: 'ofField' },
      ],
      validation: {
        schema: { type: 'string' },
        defaultValue: 'ofComponent',
      },
      accordian: 'label',
      isFxNotRequired: true,
      conditionallyRender: [
        {
          key: 'alignment',
          value: 'side',
        },
        {
          key: 'auto',
          value: false,
        },
      ],
    },

    fieldBackgroundColor: {
      type: 'colorSwatches',
      displayName: 'Background',
      validation: { schema: { type: 'string' }, defaultValue: 'var(--cc-surface1-surface)' },
      accordian: 'field',
    },
    fieldBorderColor: {
      type: 'colorSwatches',
      displayName: 'Border',
      validation: { schema: { type: 'string' }, defaultValue: 'var(--cc-default-border)' },
      accordian: 'field',
    },
    accentColor: {
      type: 'colorSwatches',
      displayName: 'Accent',
      validation: { schema: { type: 'string' }, defaultValue: 'var(--cc-primary-brand)' },
      accordian: 'field',
    },
    selectedTextColor: {
      type: 'colorSwatches',
      displayName: 'Text',
      validation: { schema: { type: 'string' }, defaultValue: 'var(--cc-primary-text)' },
      accordian: 'field',
    },
    placeholderTextColor: {
      type: 'colorSwatches',
      displayName: 'Placeholder Text',
      validation: { schema: { type: 'string' }, defaultValue: 'var(--cc-placeholder-text)' },
      accordian: 'field',
    },
    errTextColor: {
      type: 'colorSwatches',
      displayName: 'Error text',
      validation: { schema: { type: 'string' }, defaultValue: 'var(--cc-error-systemStatus)' },
      accordian: 'field',
    },
    icon: {
      type: 'icon',
      displayName: 'Icon',
      validation: { schema: { type: 'string' }, defaultValue: 'IconHome2' },
      accordian: 'field',
      visibility: false,
    },
    iconColor: {
      type: 'colorSwatches',
      displayName: '',
      showLabel: false,
      validation: {
        schema: { type: 'string' },
        defaultValue: 'var(--cc-default-icon)',
      },
      accordian: 'field',
    },
    fieldBorderRadius: {
      // A dropdown of the app theme's radii + Custom (this number); the choice is styles.fieldBorderRadiusStyle.
      themeTokens: 'borderRadius',
      type: 'input',
      displayName: 'Border radius',
      validation: { schema: { type: 'union', schemas: [{ type: 'string' }, { type: 'number' }] }, defaultValue: '6' },
      accordian: 'field',
    },
    boxShadow: {
      // A dropdown of the app theme's shadows + Custom (this shadow); the choice is styles.boxShadowStyle.
      themeTokens: 'shadows',
      type: 'boxShadow',
      displayName: 'Box shadow',
      validation: {
        schema: { type: 'union', schemas: [{ type: 'string' }, { type: 'number' }] },
        defaultValue: '0px 0px 0px 0px #00000040',
      },
      accordian: 'field',
    },
    menuWidthMode: {
      type: 'select',
      displayName: 'Menu width',
      validation: {
        schema: { type: 'string' },
        defaultValue: 'matchField',
      },
      options: [
        { name: 'Match the field', value: 'matchField' },
        { name: 'Match the content', value: 'matchContent' },
        { name: 'Custom', value: 'custom' },
      ],
      accordian: 'field',
      isFxNotRequired: true,
      description: 'Control dropdown menu width: match field, match content, or set custom.',
    },
    menuCustomWidth: {
      type: 'input',
      displayName: 'Custom menu width',
      validation: {
        schema: { type: 'union', schemas: [{ type: 'string' }, { type: 'number' }] },
      },
      conditionallyRender: {
        key: 'menuWidthMode',
        value: 'custom',
      },
      accordian: 'field',
    },
    padding: {
      type: 'switch',
      displayName: 'Padding',
      validation: {
        schema: { type: 'union', schemas: [{ type: 'string' }, { type: 'number' }] },
        defaultValue: 'default',
      },
      options: [
        { displayName: 'Default', value: 'default' },
        { displayName: 'None', value: 'none' },
      ],
      accordian: 'container',
    },
  },
  exposedVariables: {
    searchText: '',
    label: 'Select',
  },
  actions: [
    {
      handle: 'selectOption',
      displayName: 'Select option',
      params: [{ handle: 'select', displayName: 'Select' }],
    },
    {
      handle: 'setVisibility',
      displayName: 'Set visibility',
      params: [{ handle: 'setVisibility', displayName: 'Value', defaultValue: `{{true}}`, type: 'toggle' }],
    },
    {
      handle: 'clear',
      displayName: 'Clear',
    },
    {
      handle: 'setLoading',
      displayName: 'Set loading',
      params: [{ handle: 'setLoading', displayName: 'Value', defaultValue: `{{false}}`, type: 'toggle' }],
    },
    {
      handle: 'setDisable',
      displayName: 'Set disable',
      params: [{ handle: 'setDisable', displayName: 'Value', defaultValue: `{{false}}`, type: 'toggle' }],
    },
    {
      handle: 'setReadOnly',
      displayName: 'Set read-only',
      params: [{ handle: 'setReadOnly', displayName: 'Value', defaultValue: `{{false}}`, type: 'toggle' }],
    },
  ],
  definition: {
    others: {
      showOnDesktop: { value: '{{true}}' },
      showOnMobile: { value: '{{false}}' },
    },
    validation: {
      mandatory: { value: '{{false}}' },
      customRule: { value: null },
    },
    properties: {
      advanced: { value: `{{false}}` },
      schema: {
        value:
          "{{[\t{label: 'option1',value: 1,caption: null,disable: false,visible: true,default: true},{label: 'option2',value: 2,caption: null,disable: false,visible: true},{label: 'option3',value: 3,caption: null,disable: false,visible: true}\t]}}",
      },
      options: {
        value: [
          {
            label: 'option1',
            value: '1',
            caption: null,
            disable: { value: false },
            visible: { value: true },
            default: { value: false },
          },
          {
            label: 'option2',
            value: '2',
            caption: null,
            disable: { value: false },
            visible: { value: true },
            default: { value: true },
          },
          {
            label: 'option3',
            value: '3',
            caption: null,
            disable: { value: false },
            visible: { value: true },
            default: { value: false },
          },
        ],
      },
      label: { value: 'Select' },
      optionsLoadingState: { value: '{{false}}' },
      sort: { value: 'none' },
      placeholder: { value: 'Select an option' },
      showClearBtn: { value: '{{true}}' },
      showSearchInput: { value: '{{true}}' },
      serverSideSearch: { value: '{{false}}' },
      visibility: { value: '{{true}}' },

      collapseWhenHidden: { value: '{{false}}' },
      disabledState: { value: '{{false}}' },
      readOnlyState: { value: '{{false}}' },
      loadingState: { value: '{{false}}' },
      tooltip: { value: '' },
      tooltipFormat: { value: 'plainText' },
    },
    events: [],
    styles: {
      labelColor: { value: 'var(--cc-primary-text)' },
      labelFontSize: { value: '{{12}}' },
      labelWidth: { value: '33' },
      auto: { value: '{{true}}' },
      fieldBorderRadius: { value: '6' },
      selectedTextColor: { value: 'var(--cc-primary-text)' },
      placeholderTextColor: { value: 'var(--cc-placeholder-text)' },
      fieldBorderColor: { value: 'var(--cc-default-border)' },
      errTextColor: { value: 'var(--cc-error-systemStatus)' },
      fieldBackgroundColor: { value: 'var(--cc-surface1-surface)' },
      direction: { value: 'left' },
      alignment: { value: 'side' },
      padding: { value: 'default' },
      boxShadow: { value: '0px 0px 0px 0px #00000040' },
      // New drops follow the theme's Large radius and None shadow; a saved widget without these keys keeps its own
      // values (NEW_DROP_ONLY_STYLES in ../utils.js).
      fieldBorderRadiusStyle: { value: 'large' },
      boxShadowStyle: { value: 'none' },
      icon: { value: 'IconHome2' },
      iconVisibility: { value: false },
      iconColor: { value: 'var(--cc-default-icon)' },
      accentColor: { value: 'var(--cc-primary-brand)' },
      widthType: { value: 'ofComponent' },
      menuWidthMode: { value: 'matchField' },
      menuCustomWidth: { value: '256' },
    },
  },
};
