/**
 * DaterangePicker on a screen that is too narrow for two months side by side.
 */
import { act, fireEvent } from '@testing-library/react';
import { binding, createWidgetHarness, drain } from '@/AppBuilder/Widgets/__tests__/integration/widgetHarness';

const widget = createWidgetHarness({
  componentType: 'DaterangePicker',
  handle: 'range1',
  id: 'range1',
  defaultProperties: {
    defaultStartDate: binding('01/04/2022'),
    defaultEndDate: binding('10/04/2022'),
    format: binding('DD/MM/YYYY'),
  },
});

const realMatchMedia = window.matchMedia;
let listeners;
let screenWidth;
const setScreen = (width) => {
  screenWidth = width;
  listeners.forEach((listener) => listener());
};
const months = () => [...document.querySelectorAll('.react-datepicker__month-container')];
const shownMonths = () =>
  months().map((month) => month.querySelector('.react-datepicker__month').getAttribute('aria-label'));
const next = () => document.querySelector('.tj-datepicker-widget-right');
const previous = () => document.querySelector('.tj-datepicker-widget-left');
const pick = async (day) => {
  fireEvent.click(
    [...months()[0].querySelectorAll('.react-datepicker__day:not(.react-datepicker__day--outside-month)')].find(
      (cell) => cell.textContent === String(day)
    )
  );
  await drain();
};
const open = async (width) => {
  setScreen(width);
  widget.render({ currentMode: 'view' });
  await drain();
  fireEvent.click(document.querySelector('.datetimepicker-component input'));
  await drain();
};

describe('DaterangePicker on a narrow screen', () => {
  beforeEach(async () => {
    listeners = new Set();
    jest.spyOn(console, 'log').mockImplementation(() => {});
    await widget.setup();
    window.matchMedia = (query) => ({
      get matches() {
        return screenWidth <= Number(/max-width:\s*([\d.]+)px/.exec(query)?.[1]);
      },
      addEventListener: (_type, listener) => listeners.add(listener),
      removeEventListener: (_type, listener) => listeners.delete(listener),
      addListener: () => {},
      removeListener: () => {},
    });
  });
  afterEach(() => {
    widget.teardown();
    window.matchMedia = realMatchMedia;
    jest.restoreAllMocks();
  });

  test.each([360, 448])('a %ipx screen shows one month with both arrows', async (width) => {
    // Break this catches: two months always, or a header that hides "next" because it expects a second month.
    await open(width);
    expect(months()).toHaveLength(1);
    expect(previous()).toBeInTheDocument();
    expect(next()).toBeInTheDocument();
  });

  test('a wide screen keeps two months, with one arrow at each side', async () => {
    // Break this catches: a change for existing desktop users.
    await open(1280);
    expect(months()).toHaveLength(2);
    expect(months()[0]).toContainElement(previous());
    expect(months()[0]).not.toContainElement(next());
    expect(months()[1]).toContainElement(next());
  });

  test('picks a range in the same month without a month change', async () => {
    // Break this catches: a calendar that jumps to the next month after the start date.
    await open(448);
    await pick(5);
    expect(shownMonths()[0]).toMatch(/April, 2022/);
    await pick(20);
    expect(widget.exposed()).toMatchObject({ startDate: '05/04/2022', endDate: '20/04/2022' });
  });

  test('keeps the start date when the end date is in the next month', async () => {
    // Break this catches: a month change that drops the start date.
    await open(448);
    await pick(28);
    fireEvent.click(next());
    await drain();
    expect(shownMonths()[0]).toMatch(/May, 2022/);
    await pick(3);
    expect(widget.exposed()).toMatchObject({ startDate: '28/04/2022', endDate: '03/05/2022' });
  });

  test('changes the number of months when the phone turns', async () => {
    // Break this catches: a screen width that is read only once.
    await open(448);
    expect(months()).toHaveLength(1);
    await act(async () => setScreen(950));
    expect(months()).toHaveLength(2);
  });
});
