export const calendarConfig = {
  name: 'Calendar',
  displayName: 'Calendar',
  description: 'Display calendar events',
  component: 'Calendar',
  defaultSize: {
    width: 30,
    height: 600,
  },
  others: {
    showOnDesktop: { type: 'toggle', displayName: 'Show on desktop' },
    showOnMobile: { type: 'toggle', displayName: 'Show on mobile' },
  },
  properties: {
    dateFormat: { type: 'code', displayName: 'Date format' },
    defaultDate: { type: 'code', displayName: 'Default date' },
    events: { type: 'code', displayName: 'Events' },
    resources: { type: 'code', displayName: 'Resources' },
    defaultView: { type: 'code', displayName: 'Default view' },
    startTime: {
      type: 'code',
      displayName: 'Start time on week and day view',
    },
    endTime: { type: 'code', displayName: 'End time on week and day view' },
    displayToolbar: { type: 'toggle', displayName: 'Show toolbar' },
    displayViewSwitcher: {
      type: 'toggle',
      displayName: 'Show view switcher',
    },
    highlightToday: { type: 'toggle', displayName: 'Highlight today' },
    showPopOverOnEventClick: {
      type: 'toggle',
      displayName: 'Show popover when event is clicked',
    },
    visibility: {
      type: 'toggle',
      displayName: 'Visibility',
      validation: {
        schema: { type: 'boolean' },
        defaultValue: true,
      },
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
      validation: { schema: { type: 'string' } },
      section: 'additionalActions',
      placeholder: 'Enter tooltip text',
      showLabel: false,
    },
  },
  events: {
    onCalendarEventSelect: { displayName: 'On Event Select' },
    onCalendarSlotSelect: { displayName: 'On Slot Select' },
    onCalendarNavigate: { displayName: 'On Date Navigate' },
    onCalendarViewChange: { displayName: 'On View Change' },
  },
  styles: {
    cellSizeInViewsClassifiedByResource: {
      type: 'select',
      displayName: 'Cell size in views classified by resource',
      options: [
        { name: 'Compact', value: 'compact' },
        { name: 'Spacious', value: 'spacious' },
      ],
    },
    weekDateFormat: {
      type: 'code',
      displayName: 'Header date format on week view',
    },
    borderColor: {
      type: 'colorSwatches',
      displayName: 'Border color',
      validation: {
        schema: { type: 'string' },
        defaultValue: 'var(--cc-weak-border)',
      },
    },
    borderRadius: {
      type: 'numberInput',
      displayName: 'Border radius',
      // A dropdown of the app theme's radii + Custom (this number); the choice is styles.borderRadiusStyle.
      themeTokens: 'borderRadius',
      validation: {
        schema: { type: 'number' },
        defaultValue: 6,
      },
    },
    boxShadow: {
      type: 'boxShadow',
      displayName: 'Box shadow',
      validation: { schema: { type: 'union', schemas: [{ type: 'string' }, { type: 'number' }] } },
      defaultValue: '0px 0px 0px 0px #00000040',
      // A dropdown of the app theme's shadows + Custom (this shadow); the choice is styles.boxShadowStyle.
      themeTokens: 'shadows',
    },
  },
  exposedVariables: {
    selectedEvent: {},
    selectedSlots: {},
    currentView: 'month',
    currentDate: undefined,
  },
  definition: {
    others: {
      showOnDesktop: { value: '{{true}}' },
      showOnMobile: { value: '{{false}}' },
    },
    properties: {
      dateFormat: {
        value: 'MM-DD-YYYY HH:mm:ss A Z',
      },
      defaultDate: {
        value: '{{moment().format("MM-DD-YYYY HH:mm:ss A Z")}}',
      },
      events: {
        value:
          "{{[\n\t\t{\n\t\t\t title: 'Sample event',\n\t\t\t start: `${moment().startOf('day').format('MM-DD-YYYY HH:mm:ss A Z')}`,\n\t\t\t end: `${moment().endOf('day').format('MM-DD-YYYY HH:mm:ss A Z')}`,\n\t\t\t allDay: false\n\t\t}\n]}}",
      },
      resources: {
        value: '{{[]}}',
      },
      defaultView: {
        value: "{{'month'}}",
      },
      startTime: {
        value: "{{moment().startOf('day').format('MM-DD-YYYY HH:mm:ss A Z')}}",
      },
      endTime: {
        value: "{{moment().endOf('day').format('MM-DD-YYYY HH:mm:ss A Z')}}",
      },
      displayToolbar: {
        value: true,
      },
      displayViewSwitcher: {
        value: true,
      },
      highlightToday: {
        value: true,
      },
      showPopOverOnEventClick: {
        value: false,
      },
      visibility: { value: '{{true}}' },
      tooltip: { value: '' },
      tooltipFormat: { value: 'plainText' },
    },
    events: [],
    styles: {
      cellSizeInViewsClassifiedByResource: { value: 'spacious' },
      weekDateFormat: { value: 'DD MMM' },
      borderColor: { value: 'var(--cc-weak-border)' },
      borderRadius: { value: 6 },
      boxShadow: { value: '0px 0px 0px 0px #00000040' },
      // New drops follow the theme's Large radius and None shadow; a saved widget without these keys keeps its own
      // values (NEW_DROP_ONLY_STYLES in ../utils.js).
      borderRadiusStyle: { value: 'large' },
      boxShadowStyle: { value: 'none' },
    },
  },
};
