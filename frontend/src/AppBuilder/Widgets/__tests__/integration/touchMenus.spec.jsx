/**
 * Menus on a touch screen: what a finger does to a dropdown, multiselect, tags input or country selector.
 *
 * react-select cancels `touchend` on its control, so the browser sends no mousedown and no click after a tap there.
 * These tests therefore send touch events only.
 */
import { fireEvent } from '@testing-library/react';
import { createWidgetHarness, binding, option, drain } from './widgetHarness';

const OPTIONS = [option('option1', '1'), option('option2', '2'), option('option3', '3')];
// jsdom drops `item()` from a TouchList, and react-select reads it. So the lists go on a plain event.
const send = (element, type, y, isEnd = false) => {
  const list = [{ identifier: 1, target: element, clientX: 50, clientY: y }];
  list.item = (index) => list[index];
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(event, { touches: isEnd ? [] : list, changedTouches: list });
  fireEvent(element, event);
};
const touch = async (element, { toY = 100 } = {}) => {
  send(element, 'touchstart', 100);
  if (toY !== 100) send(element, 'touchmove', toY);
  send(element, 'touchend', toY, true);
  await drain();
};
const tap = (element) => touch(element);
const swipe = (element) => touch(element, { toY: 20 });

const WIDGETS = [
  {
    componentType: 'DropdownV2',
    properties: { options: { value: OPTIONS }, showSearchInput: binding('{{true}}') },
    control: () => document.querySelector('.dropdownV2-widget [class*="-control"]'),
  },
  {
    componentType: 'MultiselectV2',
    properties: { options: { value: OPTIONS }, values: binding('{{[]}}'), showSearchInput: binding('{{true}}') },
    control: () => document.querySelector('.multiselect-widget [class*="-control"]'),
  },
  {
    componentType: 'TagsInput',
    properties: { options: { value: OPTIONS }, values: binding('{{[]}}'), enableSearch: binding('{{true}}') },
    control: () => document.querySelector('[id^="component-w1"] [class*="-control"]'),
  },
  {
    componentType: 'PhoneInput',
    properties: { isCountryChangeEnabled: binding('{{true}}') },
    control: () => document.querySelector('.country-w1__control'),
  },
  {
    componentType: 'CurrencyInput',
    properties: { isCountryChangeEnabled: binding('{{true}}') },
    control: () => document.querySelector('.country-w1__control'),
  },
];
const isMenuOpen = () => !!document.querySelector('.tj-widget-overlay');

describe.each(WIDGETS)('$componentType menu on a touch screen', ({ componentType, properties, control }) => {
  const harness = createWidgetHarness({ componentType, handle: 'widget1', id: 'w1', offsetHeight: 300 });
  beforeEach(async () => {
    await harness.setup();
    harness.render({ currentMode: 'view', properties });
    await drain();
  });
  afterEach(() => harness.teardown());

  test('a tap on the field opens the menu', async () => {
    // Break this catches: a field that opens on `click` only, which never comes after a tap on react-select.
    await tap(control());
    expect(isMenuOpen()).toBe(true);
  });

  test('a swipe that starts on the field does not open the menu', async () => {
    // Break this catches: a touchend handler that does not check if the finger moved.
    await swipe(control());
    expect(isMenuOpen()).toBe(false);
  });

  test('a tap on another field closes the open menu, and a swipe does not', async () => {
    // Break this catches: an outside listener for `mousedown` only.
    await tap(control());
    const other = document.createElement('div');
    other.addEventListener('touchend', (e) => e.preventDefault());
    document.body.appendChild(other);
    try {
      await swipe(other);
      expect(isMenuOpen()).toBe(true);
      await tap(other);
      expect(isMenuOpen()).toBe(false);
    } finally {
      other.remove();
    }
  });
});

describe('Country selector on a touch screen', () => {
  const harness = createWidgetHarness({ componentType: 'PhoneInput', handle: 'widget1', id: 'w1' });
  beforeEach(() => harness.setup());
  afterEach(() => harness.teardown());
  const control = () => document.querySelector('.country-w1__control');
  const india = () =>
    [...document.querySelectorAll('.country-w1__option')].find((o) => /^India \+91/.test(o.textContent));

  test('a tap on a country picks it', async () => {
    // Break this catches: a tap in the menu that closes the menu before the click on the option.
    harness.render({ currentMode: 'view', properties: { isCountryChangeEnabled: binding('{{true}}') } });
    await drain();
    await tap(control());
    const row = india();
    await tap(row);
    expect(row.isConnected).toBe(true);
    fireEvent.mouseDown(row);
    fireEvent.click(row);
    await drain();
    expect(harness.exposed().country).toBe('IN');
  });

  test.each([
    ['country change is off', { isCountryChangeEnabled: binding('{{false}}') }],
    ['the field is disabled', { isCountryChangeEnabled: binding('{{true}}'), disabledState: binding('{{true}}') }],
  ])('a tap does nothing when %s', async (_name, properties) => {
    // Break this catches: a touch handler without the guards of the click handler.
    harness.render({ currentMode: 'view', properties });
    await drain();
    await tap(control());
    expect(isMenuOpen()).toBe(false);
  });
});
