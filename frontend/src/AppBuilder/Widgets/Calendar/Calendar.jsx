import React, { useEffect, useRef, useState } from 'react';
import { Calendar as ReactCalendar, momentLocalizer } from 'react-big-calendar';
import moment from 'moment';
import 'react-big-calendar/lib/css/react-big-calendar.css';
import { CalendarEventPopover } from './CalendarPopover';
import './Calendar.scss';
import _ from 'lodash';
import { themedRadius, themedShadow } from '@/AppBuilder/_helpers/themeStyles';

const localizer = momentLocalizer(moment);

// Parse an event date with the widget dateFormat, falling back to ISO-8601/native
// parsing when the string does not match that format (e.g. 2026-10-23T09:00:00Z
// under the default MM-DD-YYYY format) so manually supplied events still render.
const parseEventDate = (value, dateFormat) => {
  if (value instanceof Date) return value;
  let parsed = moment(value, dateFormat);
  if (!parsed.isValid()) parsed = moment(value);
  return parsed.toDate();
};

const prepareEvent = (event, dateFormat) => ({
  ...event,
  start: parseEventDate(event.start, dateFormat),
  end: parseEventDate(event.end, dateFormat),
});

const parseDate = (date, dateFormat) => {
  const parsed = moment(date, dateFormat).toDate();

  //handle invalid dates
  if (isNaN(parsed.getTime())) {
    return null;
  }

  return parsed;
};

const allowedCalendarViews = ['month', 'week', 'day'];

export default function Calendar({
  id,
  component,
  height,
  properties,
  styles,
  fireEvent,
  darkMode,
  containerProps,
  removeComponent,
  setExposedVariable,
  dataCy,
}) {
  // The box and the calendar inside share one radius: the theme item's, or the widget's own number.
  const radius = themedRadius(styles.borderRadiusStyle, styles.borderRadius);
  const style = { height, borderRadius: radius, overflow: 'hidden' };
  const resourcesParam = properties.resources?.length === 0 ? {} : { resources: properties.resources };
  // Accept an array of events or a single bare event object (QA configures one object).
  const rawEvents = Array.isArray(properties?.events)
    ? properties?.events
    : properties?.events && typeof properties?.events === 'object'
      ? [properties.events]
      : [];
  const events = rawEvents.map((event) => prepareEvent(event, properties.dateFormat));

  const [currentView, setCurrentView] = useState(properties.defaultView || 'month');
  const defaultDate = parseDate(properties.defaultDate, properties.dateFormat);
  const todayStartTime = moment().startOf('day').toDate();
  const todayEndTime = moment().endOf('day').toDate();
  const startTime = properties.startTime ? parseDate(properties.startTime, properties.dateFormat) : todayStartTime;
  const endTime = properties.endTime ? parseDate(properties.endTime, properties.dateFormat) : todayEndTime;

  const [currentDate, setCurrentDate] = useState(defaultDate);
  const [eventPopoverOptions, setEventPopoverOptions] = useState({ show: false });
  const isInitialRender = useRef(true);
  // visibility lives in properties (Additional Actions). The old styles place is dropped on load
  // (MOVED_COMPONENT_KEYS), so it is never read here.
  const visibility = properties.visibility ?? true;

  const eventPropGetter = (event) => {
    const backgroundColor = event.color ?? 'var(--cc-primary-brand)';
    const textStyle =
      event.textOrientation === 'vertical' && currentView != 'month'
        ? { writingMode: 'vertical-rl', textOrientation: 'mixed' }
        : {};
    const color = event.textColor ?? 'white';
    const style = { backgroundColor, ...textStyle, padding: 3, paddingLeft: 5, paddingRight: 5, color };

    return { style };
  };

  const slotSelectHandler = (calendarSlots) => {
    const { slots, start, end, resourceId, action } = calendarSlots;
    const formattedSlots = slots.map((slot) => moment(slot).format(properties.dateFormat));
    const formattedStart = moment(start).format(properties.dateFormat);
    const formattedEnd = moment(end).format(properties.dateFormat);

    const selectedSlots = {
      slots: formattedSlots,
      start: formattedStart,
      end: formattedEnd,
      resourceId,
      action,
    };

    fireEvent('onCalendarSlotSelect', { id, selectedSlots });
  };

  function popoverClosed() {
    setEventPopoverOptions({
      ...eventPopoverOptions,
      show: false,
    });
  }

  useEffect(() => {
    if (defaultDate !== null) setExposedVariable('currentDate', moment(defaultDate).format(properties.dateFormat));
  }, []);

  useEffect(() => {
    const view = allowedCalendarViews.includes(properties.defaultView)
      ? properties.defaultView
      : allowedCalendarViews[0];
    if (currentView !== view || isInitialRender.current) {
      setExposedVariable('currentView', view);
      setCurrentView(view);
      isInitialRender.current = false;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [properties.defaultView]);

  useEffect(() => {
    //check if the default date is a valid date

    if (defaultDate !== null && !_.isEqual(moment(currentDate).format(properties.dateFormat), properties.defaultDate)) {
      setExposedVariable('currentDate', moment(defaultDate).format(properties.dateFormat));
    }

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(moment(defaultDate).format('DD-MM-YYYY'))]);

  const components = {
    timeGutterHeader: () => <div style={{ height: '100%', display: 'flex', alignItems: 'flex-end' }}>All day</div>,
    week: {
      header: (props) => <div>{moment(props.date).format(styles.weekDateFormat)}</div>,
    },
  };

  return (
    <div
      id={id}
      style={{
        display: visibility ? 'block' : 'none',
        boxShadow: themedShadow(styles.boxShadowStyle, styles.boxShadow),
        border: `1px solid ${styles.borderColor}`,
        borderRadius: radius,
      }}
      data-cy={dataCy}
      className="scrollbar-container"
    >
      <ReactCalendar
        className={`calendar-widget
        ${darkMode ? 'dark-mode' : ''}
        ${styles.cellSizeInViewsClassifiedByResource}
        ${properties.highlightToday ? '' : 'dont-highlight-today'}
        ${currentView === 'week' ? 'resources-week-cls' : ''}
        ${properties.displayViewSwitcher ? '' : 'hide-view-switcher'}`}
        localizer={localizer}
        date={currentDate}
        events={events}
        startAccessor="start"
        endAccessor="end"
        style={style}
        views={allowedCalendarViews}
        defaultView={properties.defaultView || allowedCalendarViews[0]}
        view={currentView}
        onView={(view) => {
          setExposedVariable('currentView', view);
          setCurrentView(view);
          fireEvent('onCalendarViewChange');
        }}
        {...resourcesParam}
        resourceIdAccessor="resourceId"
        resourceTitleAccessor="title"
        min={startTime}
        max={endTime}
        onSelectEvent={(calendarEvent, e) => {
          fireEvent('onCalendarEventSelect', { id, calendarEvent });
          if (properties.showPopOverOnEventClick)
            setEventPopoverOptions({
              ...eventPopoverOptions,
              show: true,
              offset: {
                left: e.target.getBoundingClientRect().x,
                top: e.target.getBoundingClientRect().y,
                width: e.target.getBoundingClientRect().width,
                height: e.target.getBoundingClientRect().height,
              },
            });
        }}
        onNavigate={(date) => {
          const formattedDate = moment(date).format(properties.dateFormat);
          setExposedVariable('currentDate', formattedDate);
          setCurrentDate(date);
          fireEvent('onCalendarNavigate');
        }}
        selectable={true}
        onSelectSlot={slotSelectHandler}
        toolbar={properties.displayToolbar}
        eventPropGetter={eventPropGetter}
        tooltipAccessor="tooltip"
        popup={true}
        components={components}
      />
      <CalendarEventPopover
        id={id}
        calendarWidgetId={id}
        darkMode={darkMode}
        show={eventPopoverOptions.show}
        offset={eventPopoverOptions.offset}
        containerProps={containerProps}
        removeComponent={removeComponent}
        popoverClosed={popoverClosed}
        component={component}
      />
    </div>
  );
}
