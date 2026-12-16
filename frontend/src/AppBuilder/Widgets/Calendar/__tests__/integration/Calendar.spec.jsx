import { waitFor, fireEvent } from '@testing-library/react';
import { calendarConfig } from '@tooljet/widget-definitions';
import { buildComponentMetaDefinition } from '@/_helpers/appUtils';
import {
  createWidgetHarness,
  binding,
  store,
  MODULE_ID,
  setVariableOn,
} from '@/AppBuilder/Widgets/__tests__/integration/widgetHarness';
import { componentDefinition } from '@/test/app-builder';

// Engineering scenarios for Calendar (react-big-calendar).
// Contract: frontend/ee/test/app-builder/widgets/Calendar/TESTING.md.
// Characterization specs: each is GREEN against current production and proven
// RED by the fault named in its `// Break this catches:` note.
//
// Facts pinned here (all characterized as-is, no production change):
//  - react-big-calendar mounts under jsdom but is lazy (TrackedSuspense), so every
//    test waits on the real `.rbc-calendar`, never on a config-default exposed var.
//  - selectedEvent/selectedSlots are published by the REAL eventsSlice (not the widget);
//    selectedEvent.start/end are timezone-dependent ISO strings, asserted shape-only.
//  - currentDate/currentView are the deterministic exposed contract, seeded fixed.
//  - Calendar has NO CSA, NO validation, NO loading/disabled - only visibility.

const ID = 'calendar1';

const defaultProperties = {
  dateFormat: binding('MM-DD-YYYY'),
  defaultDate: binding('06-15-2022'),
  events: binding(
    "{{[{ title: 'Sample event', start: '06-15-2022', end: '06-15-2022', allDay: true, color: 'lightgreen' }]}}"
  ),
  resources: binding('{{[]}}'),
  defaultView: binding("{{'month'}}"),
  startTime: binding('06-15-2022'),
  endTime: binding('06-15-2022'),
  displayToolbar: binding('{{true}}'),
  displayViewSwitcher: binding('{{true}}'),
  highlightToday: binding('{{true}}'),
  showPopOverOnEventClick: binding('{{false}}'),
  // moved from styles to properties (Additional Actions, bug-fix batch 2026-10-27)
  visibility: binding('{{true}}'),
  tooltip: binding(''),
  tooltipFormat: binding('plainText'),
};

const defaultStyles = {
  cellSizeInViewsClassifiedByResource: binding('spacious'),
  weekDateFormat: binding('DD MMM'),
  borderColor: binding('var(--cc-weak-border)'),
  borderRadius: binding('{{6}}'),
  // The scenarios above the theme ones drive the widget's own radius / shadow (Custom); new drops default to the
  // theme's Large / None (Calendar-THEME-001).
  borderRadiusStyle: binding('custom'),
  boxShadowStyle: binding('custom'),
  boxShadow: binding('0px 0px 0px 0px #00000040'),
};

const widget = createWidgetHarness({
  componentType: 'Calendar',
  handle: ID,
  id: ID,
  defaultProperties,
  defaultStyles,
});

const exposed = () => store().getExposedValueOfComponent(ID, MODULE_ID);
const calRoot = () => document.querySelector('.scrollbar-container');
const rbc = () => document.querySelector('.rbc-calendar');
const toolbarBtn = (text) =>
  Array.from(document.querySelectorAll('.rbc-toolbar button')).find((b) => b.textContent === text);
const waitCal = () => waitFor(() => expect(rbc()).toBeTruthy(), { timeout: 8000 });
const clickBtn = (btn) => widget.session.store.act(async () => fireEvent.click(btn));

const navCounter = () =>
  setVariableOn(ID, 'onCalendarNavigate', { key: 'navCount', value: '{{(variables.navCount ?? 0) + 1}}' });
const viewCounter = () =>
  setVariableOn(ID, 'onCalendarViewChange', { key: 'viewCount', value: '{{(variables.viewCount ?? 0) + 1}}' });
const eventCounter = () =>
  setVariableOn(ID, 'onCalendarEventSelect', { key: 'evtCount', value: '{{(variables.evtCount ?? 0) + 1}}' });

describe('Calendar widget', () => {
  beforeEach(() => widget.setup());
  afterEach(() => widget.teardown());

  test('[Calendar-VAR-001] mount publishes currentDate/currentView and react-big-calendar renders', async () => {
    // Break this catches: not publishing currentDate on mount (Calendar.jsx:96-98)
    // or the currentView normalization effect (Calendar.jsx:100-107).
    widget.render({});
    await waitCal();

    await waitFor(() => expect(exposed().currentDate).toBe('06-15-2022'));
    expect(exposed().currentView).toBe('month');
  });

  test('[Calendar-VIEW-001] defaultView day/week pass through to currentView', async () => {
    // Break this catches: the allowed-view pass-through in the defaultView effect
    // (Calendar.jsx:101-102), so a valid view is dropped.
    widget.render({ properties: { defaultView: binding("{{'week'}}") } });
    await waitCal();
    await waitFor(() => expect(exposed().currentView).toBe('week'));

    widget.render({ properties: { defaultView: binding("{{'day'}}") } });
    await waitCal();
    await waitFor(() => expect(exposed().currentView).toBe('day'));
  });

  test('[Calendar-VIEW-002] clicking the view switcher updates currentView and fires onCalendarViewChange', async () => {
    // Break this catches: onView not updating currentView / not firing the event
    // (Calendar.jsx:162-166).
    widget.render({ events: viewCounter() });
    await waitCal();

    await clickBtn(toolbarBtn('Week'));

    await waitFor(() => expect(exposed().currentView).toBe('week'));
    expect(widget.variables().viewCount).toBe(1);
  });

  test('[Calendar-VIEW-004] a defaultView binding change re-publishes currentView', async () => {
    // Break this catches: the defaultView effect not reacting to a property change
    // (Calendar.jsx:100-107 deps); regression 98eccc5390.
    widget.render({});
    await waitCal();
    await waitFor(() => expect(exposed().currentView).toBe('month'));

    await widget.session.store.act(async () => {
      widget.setComponentProperty(ID, 'defaultView', 'week', 'properties');
    });

    await waitFor(() => expect(exposed().currentView).toBe('week'));
  });

  test('[Calendar-NAV-001] clicking Next advances currentDate and fires onCalendarNavigate', async () => {
    // Break this catches: onNavigate not updating currentDate / not firing the event
    // (Calendar.jsx:191-196).
    widget.render({ events: navCounter() });
    await waitCal();
    await waitFor(() => expect(exposed().currentDate).toBe('06-15-2022'));

    await clickBtn(toolbarBtn('Next'));

    await waitFor(() => expect(exposed().currentDate).toBe('07-15-2022'));
    expect(widget.variables().navCount).toBe(1);
  });

  test('[Calendar-NAV-002] clicking Back moves currentDate back and fires onCalendarNavigate', async () => {
    // Break this catches: onNavigate mis-formatting the date or not firing the event
    // (Calendar.jsx:191-196).
    widget.render({ events: navCounter() });
    await waitCal();
    await waitFor(() => expect(exposed().currentDate).toBe('06-15-2022'));

    await clickBtn(toolbarBtn('Back'));

    await waitFor(() => expect(exposed().currentDate).toBe('05-15-2022'));
    expect(widget.variables().navCount).toBe(1);
  });

  test('[Calendar-NAV-003] a defaultDate binding change re-inits currentDate', async () => {
    // Break this catches: the defaultDate effect not re-publishing currentDate
    // (Calendar.jsx:108-115).
    widget.render({});
    await waitCal();
    await waitFor(() => expect(exposed().currentDate).toBe('06-15-2022'));

    await widget.session.store.act(async () => {
      widget.setComponentProperty(ID, 'defaultDate', '08-20-2022', 'properties');
    });

    await waitFor(() => expect(exposed().currentDate).toBe('08-20-2022'));
  });

  test('[Calendar-EVENT-001] clicking an event publishes selectedEvent and fires onCalendarEventSelect', async () => {
    // Break this catches: onSelectEvent not firing onCalendarEventSelect with the
    // event payload (Calendar.jsx:167-181 -> eventsSlice.js:366-369).
    widget.render({ events: eventCounter() });
    await waitCal();
    await waitFor(() => expect(document.querySelector('.rbc-event')).toBeTruthy());

    await clickBtn(document.querySelector('.rbc-event'));

    await waitFor(() => expect(exposed().selectedEvent?.title).toBe('Sample event'));
    const se = exposed().selectedEvent;
    expect(se.allDay).toBe(true);
    expect(se.color).toBe('lightgreen');
    // start/end are timezone-dependent Date objects (D-02) - assert shape, not an instant
    expect(se.start).toBeTruthy();
    expect(Number.isNaN(new Date(se.start).getTime())).toBe(false);
    expect(widget.variables().evtCount).toBe(1);
  });

  test('[Calendar-EVENT-002] ISO-8601 event dates render and clicking publishes selectedEvent', async () => {
    // Break this catches: prepareEvent parsing event dates ONLY with the widget
    // dateFormat (Calendar.jsx:11-15) — an ISO string like 2026-10-23T09:00:00Z
    // under 'MM-DD-YYYY' becomes Invalid Date, react-big-calendar silently drops
    // the event, and selectedEvent can never be populated (QA bugs 1 + 4,
    // 2026-10-27: "manually added events not reflected" / "selectedEvent empty").
    widget.render({
      properties: {
        defaultDate: binding('10-23-2026'),
        events: binding("{{[{ title: 'Quick Standup', start: '2026-10-23T09:00:00Z', end: '2026-10-23T09:15:00Z' }]}}"),
      },
    });
    await waitCal();

    await waitFor(() => expect(document.querySelector('.rbc-event')).toBeTruthy());
    expect(document.body.textContent).toContain('Quick Standup');

    await clickBtn(document.querySelector('.rbc-event'));
    await waitFor(() => expect(exposed().selectedEvent?.title).toBe('Quick Standup'));
    expect(Number.isNaN(new Date(exposed().selectedEvent.start).getTime())).toBe(false);
  });

  test('[Calendar-EVENT-003] a single event object (not an array) still renders', async () => {
    // Break this catches: the Array.isArray(events) guard (Calendar.jsx:44-46)
    // silently discarding a bare event object — QA's repro configures Events with
    // one object, which renders nothing (bug 4 example shape, 2026-10-27).
    widget.render({
      properties: {
        events: binding("{{({ title: 'Solo standup', start: '06-15-2022', end: '06-15-2022', allDay: true })}}"),
      },
    });
    await waitCal();

    await waitFor(() => expect(document.querySelector('.rbc-event')).toBeTruthy());
    expect(document.body.textContent).toContain('Solo standup');
  });

  test('[Calendar-DATE-001] currentDate honors a custom dateFormat', async () => {
    // Break this catches: not formatting currentDate with the widget dateFormat
    // (Calendar.jsx:96-98).
    widget.render({ properties: { dateFormat: binding('YYYY/MM/DD'), defaultDate: binding('2022/06/15') } });
    await waitCal();

    await waitFor(() => expect(exposed().currentDate).toBe('2022/06/15'));
  });

  test('[Calendar-DATE-002] an invalid defaultDate leaves currentDate unpublished', async () => {
    // Break this catches: publishing currentDate for an invalid date instead of
    // guarding on parseDate null (Calendar.jsx:17-24,96-98).
    widget.render({ properties: { defaultDate: binding('not-a-date') } });
    await waitCal();

    // give the mount effect a tick, then assert it stayed unpublished
    await waitFor(() => expect(rbc()).toBeTruthy());
    expect(exposed().currentDate).toBeFalsy();
  });

  test('[Calendar-STYLE-001] visibility=false hides the root with display:none', async () => {
    // Break this catches: dropping the visibility -> display:none mapping or the
    // properties.visibility read (Calendar.jsx) after the styles->properties move
    // (bug-fix batch 2026-10-27).
    widget.render({ properties: { visibility: binding('{{false}}') } });
    await waitFor(() => expect(calRoot()).toBeTruthy(), { timeout: 8000 });

    expect(calRoot()).toHaveStyle({ display: 'none' });
  });

  test('[Calendar-MOVED-001] the moved keys are read from their new place; a stale old place is dropped on load', async () => {
    // Break this catches: a reader that still uses an old place (styles.visibility, general.tooltip,
    // generalStyles.boxShadow). Until the cleanup migration the database keeps both places in sync; the App Builder
    // drops the old one when the app loads, so such a reader breaks now, not after the cleanup. The old places here
    // disagree with the new ones, as a stale old place would.
    const MOVED = 'calMoved';
    const definition = componentDefinition(
      MOVED,
      'calmoved1',
      'Calendar',
      {
        dateFormat: binding('MM-DD-YYYY'),
        defaultDate: binding('06-15-2022'),
        events: binding('{{[]}}'),
        resources: binding('{{[]}}'),
        visibility: binding('{{true}}'),
      },
      { styles: { visibility: binding('{{false}}') } }
    );
    definition.component.definition.general.tooltip = binding('Old tooltip');
    definition.component.definition.generalStyles.boxShadow = binding('0px 0px 5px red');
    widget.render({ extraComponents: { [MOVED]: definition }, also: [{ id: MOVED, componentType: 'Calendar' }] });

    await waitFor(() => expect(document.querySelectorAll('.scrollbar-container')).toHaveLength(2), { timeout: 8000 });
    const movedRoot = document.getElementById(MOVED);
    expect(movedRoot).toBeTruthy();
    expect(movedRoot).not.toHaveStyle({ display: 'none' });
    const loaded = store().modules[MODULE_ID].pages[0].components[MOVED].component.definition;
    expect(loaded.styles).not.toHaveProperty('visibility');
    expect(loaded.general).not.toHaveProperty('tooltip');
    expect(loaded.generalStyles).not.toHaveProperty('boxShadow');
  });

  test('[Calendar-STYLE-002] borderColor is applied to the root inline border', async () => {
    // Break this catches: not forwarding borderColor to the root inline border
    // (Calendar.jsx:129).
    widget.render({ styles: { borderColor: binding('rgb(255, 0, 0)') } });
    await waitCal();

    expect(calRoot().getAttribute('style')).toContain('1px solid rgb(255, 0, 0)');
  });

  test('[Calendar-STYLE-003] borderRadius is applied to the root inline style', async () => {
    // Break this catches: not forwarding borderRadius to the root inline style
    // (Calendar.jsx:130).
    widget.render({ styles: { borderRadius: binding('{{12}}') } });
    await waitCal();

    expect(calRoot()).toHaveStyle({ borderRadius: '12px' });
  });

  test('[Calendar-STYLE-004] highlightToday=false adds the dont-highlight-today class', async () => {
    // Break this catches: dropping the highlightToday -> dont-highlight-today class
    // (Calendar.jsx:137).
    widget.render({ properties: { highlightToday: binding('{{false}}') } });
    await waitCal();

    expect(rbc().className).toContain('dont-highlight-today');
  });

  test('[Calendar-STYLE-005] displayViewSwitcher=false adds the hide-view-switcher class', async () => {
    // Break this catches: dropping the displayViewSwitcher -> hide-view-switcher
    // class (Calendar.jsx:139).
    widget.render({ properties: { displayViewSwitcher: binding('{{false}}') } });
    await waitCal();

    expect(rbc().className).toContain('hide-view-switcher');
  });

  test('[Calendar-STYLE-006] cellSize class on mount and resources-week-cls on week view', async () => {
    // Break this catches: dropping the cellSize class or the week -> resources-week-cls
    // class (Calendar.jsx:136,138).
    widget.render({ styles: { cellSizeInViewsClassifiedByResource: binding('compact') } });
    await waitCal();
    expect(rbc().className).toContain('compact');

    await clickBtn(toolbarBtn('Week'));
    await waitFor(() => expect(rbc().className).toContain('resources-week-cls'));
  });

  test('[Calendar-STYLE-007] boxShadow is applied to the root inline style', async () => {
    // Break this catches: dropping the styles.boxShadow -> root inline box-shadow
    // forwarding (Calendar.jsx) — registered in calendar.js since the 2026-10-27
    // batch (required by the NewRevampedComponents import normalization).
    widget.render({ styles: { boxShadow: binding('1px 2px 3px 0px #11223344') } });
    await waitCal();

    expect(calRoot().getAttribute('style')).toContain('box-shadow: 1px 2px 3px 0px #11223344');
  });

  test('[Calendar-TOOLBAR-001] displayToolbar=false removes the toolbar', async () => {
    // Break this catches: not forwarding displayToolbar to react-big-calendar
    // (Calendar.jsx:206), so the toolbar always renders.
    widget.render({ properties: { displayToolbar: binding('{{false}}') } });
    await waitCal();

    expect(document.querySelector('.rbc-toolbar')).toBeNull();
  });

  test('[Calendar-WEEKFMT-001] weekDateFormat drives the week-view header', async () => {
    // Break this catches: the custom week header not using styles.weekDateFormat
    // (Calendar.jsx:117-122).
    widget.render({
      properties: { defaultView: binding("{{'week'}}") },
      styles: { weekDateFormat: binding('DD MMM') },
    });
    await waitCal();

    await waitFor(() => expect(document.body.textContent).toContain('15 Jun'));
  });

  test('[Calendar-PREC-001] a user navigate survives an unrelated property re-resolve', async () => {
    // Break this catches: re-initialising currentDate from defaultDate on an
    // unrelated re-resolve (Calendar.jsx:108-115), clobbering the user navigate.
    widget.render({ events: navCounter() });
    await waitCal();
    await clickBtn(toolbarBtn('Next'));
    await waitFor(() => expect(exposed().currentDate).toBe('07-15-2022'));

    await widget.session.store.act(async () => {
      widget.setComponentProperty(ID, 'highlightToday', '{{false}}', 'properties');
    });

    expect(exposed().currentDate).toBe('07-15-2022');
  });
});

// Theme border radius / box shadow (contract D-14; Button's D-03..D-06 transferred).
describe('Calendar: theme border radius and box shadow', () => {
  beforeEach(widget.setup);
  afterEach(widget.teardown);
  const themedRoot = () => document.getElementById(ID);

  test('[Calendar-THEME-001] a newly dropped Calendar starts on the theme Large radius and no shadow, with the theme dropdowns', () => {
    // Break this catches: the config losing the new-drop defaults or the inspector's theme dropdowns.
    expect(calendarConfig.definition.styles.borderRadiusStyle).toEqual({ value: 'large' });
    expect(calendarConfig.definition.styles.boxShadowStyle).toEqual({ value: 'none' });
    expect(calendarConfig.styles.borderRadius.themeTokens).toBe('borderRadius');
    expect(calendarConfig.styles.boxShadow.themeTokens).toBe('shadows');
  });

  test('[Calendar-THEME-002] a Calendar saved before theme styles keeps its own radius and shadow after load', async () => {
    // Break this catches: the load merge stamping the new-drop defaults (Large / None) onto saved widgets.
    const saved = componentDefinition(
      ID,
      ID,
      'Calendar',
      {},
      {
        // The saved shadow is where the D-12 migration puts it: styles.boxShadow.
        styles: { borderRadius: binding('{{10}}'), boxShadow: binding('5px 5px 0px 0px #00000040') },
        seedFromRegisteredDefinition: false,
      }
    );
    const { styles } = buildComponentMetaDefinition({ [ID]: saved })[ID].component.definition;
    expect(styles).not.toHaveProperty('borderRadiusStyle');
    expect(styles).not.toHaveProperty('boxShadowStyle');

    widget.render({
      styles: { ...styles, borderRadiusStyle: binding('custom'), boxShadowStyle: binding('custom') },
    });
    await waitFor(() => expect(themedRoot()).toBeInTheDocument());
    expect(themedRoot().style.borderRadius).toBe('10px');
    expect(themedRoot().style.boxShadow).toBe('5px 5px 0px 0px #00000040');
  });

  test('[Calendar-THEME-003] a theme item renders its variable with the saved value as fallback; custom renders the saved value', async () => {
    // Break this catches: the widget rendering its raw radius / shadow whatever the theme style.
    widget.render({
      styles: {
        borderRadius: binding('{{6}}'),
        borderRadiusStyle: binding('medium'),
        boxShadow: binding('0px 0px 0px 0px #00000040'),
        boxShadowStyle: binding('b300'),
      },
    });
    await waitFor(() => expect(themedRoot()).toBeInTheDocument());
    expect(themedRoot().style.borderRadius).toBe('var(--cc-border-radius-medium, 6px)');
    expect(themedRoot().style.boxShadow).toBe('var(--cc-box-shadow-b300, 0px 0px 0px 0px #00000040)');

    widget.setComponentProperty(ID, 'borderRadiusStyle', 'custom', 'styles');
    widget.setComponentProperty(ID, 'borderRadius', '{{10}}', 'styles');
    await waitFor(() => expect(themedRoot().style.borderRadius).toBe('10px'));
  });
});
