/**
 * Read-only scenarios shared by the input widgets built on BaseInput + useInput (TextInput, EmailInput,
 * PasswordInput, TextArea, NumberInput). The behavior lives in one hook, so the test bodies live here once; each
 * widget's own spec registers them under literal `[<ComponentType>-RO-nnn]` titles, which is how its contract
 * (ee/test/app-builder/widgets/<ComponentType>/TESTING.md) finds them.
 *
 * Read-only is not Disable: the field keeps its normal look, stays focusable and its text stays selectable, but the
 * user cannot change the value. Values the app writes (setText, Default value, Form reset) still land.
 */
import { screen, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { binding, countInvocationsOn, drain } from '@/AppBuilder/Widgets/__tests__/integration/widgetHarness';

/**
 * @param {object} config
 * @param {object} config.harness   the spec's createWidgetHarness() result
 * @param {string} config.id        the component id the harness renders
 * @param {string} config.handle    the component name, which data-cy hooks are built from
 * @param {string} config.initial   a valid Default value
 * @param {string} config.typed     what a user tries to type
 * @param {string} config.written   a value the app writes through the Default value binding
 * @param {(raw: string) => any} [config.toExposed] how the widget publishes a raw value (NumberInput publishes numbers)
 * @param {boolean} [config.hasSetText] whether the widget registers the setText action
 */
export function readOnlyScenarios({
  harness,
  id,
  handle,
  initial,
  typed,
  written,
  toExposed = (raw) => raw,
  hasSetText = true,
}) {
  const input = () => document.getElementById(`component-${id}`);
  const widgetNode = () => document.querySelector('.canvas-component');
  const fieldBox = () => document.querySelector(`[data-cy="${handle}-actionable-section"]`);
  const errorText = () => document.querySelector(`[data-cy="${handle}-invalid-feedback"]`);
  const clearButton = () => screen.queryByRole('button', { name: 'Clear' });
  const callCount = (key = 'calls') => harness.variables()?.[key] ?? 0;
  const inlineStyle = (node) => (node.getAttribute('style') ?? '').toLowerCase();

  return {
    // Break this catches: rendering read-only through the `disabled` attribute (greyed, unfocusable, text not
    // selectable), or not passing `readOnly` to the input at all.
    async notEditable() {
      harness.render({
        properties: { value: binding(initial), readOnlyState: binding('{{true}}') },
        events: countInvocationsOn(id, 'onChange'),
      });
      await waitFor(() => expect(input()).toBeTruthy());

      expect(input()).toHaveAttribute('readonly');
      expect(input()).toHaveAttribute('aria-readonly', 'true');
      expect(input().disabled).toBe(false);
      expect(widgetNode().className).not.toMatch(/\bdisabled\b/);
      expect(harness.exposed().isReadOnly).toBe(true);
      expect(harness.exposed().isDisabled).toBe(false);

      await userEvent.type(input(), typed);
      await drain();

      expect(input().value).toBe(String(initial));
      expect(harness.exposed().value).toBe(toExposed(initial));
      expect(callCount()).toBe(0);
    },

    // Break this catches: the field ignoring a change of the bound property (no [readOnlyState] effect), so a
    // status/role binding that flips after load never locks or unlocks the field.
    async followsBinding() {
      harness.render({ properties: { value: binding(initial), readOnlyState: binding('{{false}}') } });
      await waitFor(() => expect(input()).toBeTruthy());
      expect(input()).not.toHaveAttribute('readonly');
      expect(harness.exposed().isReadOnly).toBe(false);

      harness.setComponentProperty(id, 'readOnlyState', '{{true}}', 'properties');
      await waitFor(() => expect(input()).toHaveAttribute('readonly'));
      expect(harness.exposed().isReadOnly).toBe(true);

      harness.setComponentProperty(id, 'readOnlyState', '{{false}}', 'properties');
      await waitFor(() => expect(input()).not.toHaveAttribute('readonly'));
      expect(harness.exposed().isReadOnly).toBe(false);
    },

    // Break this catches: dropping `setReadOnly` from the CSAs, or not republishing `isReadOnly` with it.
    async setReadOnlyAction() {
      harness.render({ properties: { value: binding(initial) } });
      await waitFor(() => expect(input()).toBeTruthy());

      await harness.act('setReadOnly', true);
      await waitFor(() => expect(input()).toHaveAttribute('readonly'));
      expect(harness.exposed().isReadOnly).toBe(true);

      await harness.act('setReadOnly', false);
      await waitFor(() => expect(input()).not.toHaveAttribute('readonly'));
      expect(harness.exposed().isReadOnly).toBe(false);
    },

    // Break this catches: blocking every write while read-only — an app that fills the field from a query after
    // load would be stuck on the old value (decision: only the user is blocked).
    async appCanWrite() {
      harness.render({ properties: { value: binding(initial), readOnlyState: binding('{{true}}') } });
      await waitFor(() => expect(input()).toBeTruthy());

      harness.setComponentProperty(id, 'value', written, 'properties');
      await waitFor(() => expect(harness.exposed().value).toBe(toExposed(written)));
      expect(input().value).toBe(String(written));

      if (hasSetText) {
        await harness.act('setText', 'by action');
        await waitFor(() => expect(harness.exposed().value).toBe('by action'));
      }
    },

    // Break this catches: still judging a read-only field — an empty mandatory read-only field would block a Form
    // with an error the user cannot fix.
    async skipsValidation() {
      harness.render({
        properties: { value: binding(''), readOnlyState: binding('{{true}}') },
        validation: { mandatory: binding('{{true}}') },
      });
      await waitFor(() => expect(input()).toBeTruthy());

      expect(harness.exposed().isValid).toBe(true);
      fireEvent.blur(input());
      await drain();
      expect(errorText()?.textContent ?? '').toBe('');
      expect(input()).toHaveAttribute('aria-invalid', 'false');

      await harness.act('setReadOnly', false);
      await waitFor(() => expect(harness.exposed().isValid).toBe(false));
      await waitFor(() => expect(errorText()).toHaveTextContent('Field cannot be empty'));
    },

    // Break this catches: firing onEnterPressed from a field the user cannot edit, or swallowing focus/blur.
    async focusBlurButNoEnter() {
      harness.render({
        properties: { value: binding(initial), readOnlyState: binding('{{true}}') },
        events: [
          ...countInvocationsOn(id, 'onFocus', { key: 'focusCalls' }),
          ...countInvocationsOn(id, 'onBlur', { key: 'blurCalls' }),
          ...countInvocationsOn(id, 'onEnterPressed', { key: 'enterCalls' }),
        ],
      });
      await waitFor(() => expect(input()).toBeTruthy());

      await userEvent.click(input());
      await drain();
      await waitFor(() => expect(callCount('focusCalls')).toBe(1));

      fireEvent.keyUp(input(), { key: 'Enter' });
      await drain();
      expect(callCount('enterCalls')).toBe(0);

      fireEvent.blur(input());
      await waitFor(() => expect(callCount('blurCalls')).toBe(1));
    },

    // Break this catches: painting the focus accent on a read-only field, which tells the user it is editable.
    async noFocusAccent() {
      harness.render({
        properties: { value: binding(initial), readOnlyState: binding('{{true}}') },
        styles: { accentColor: binding('#ff00ff') },
      });
      await waitFor(() => expect(input()).toBeTruthy());

      fireEvent.focus(input());
      await drain();

      expect(inlineStyle(fieldBox())).not.toContain('#ff00ff');
    },

    // Break this catches: Read-only overriding Disable — a field bound to both would stop looking disabled.
    async disableWins() {
      harness.render({
        properties: {
          value: binding(initial),
          readOnlyState: binding('{{true}}'),
          disabledState: binding('{{true}}'),
        },
      });
      await waitFor(() => expect(input()).toBeTruthy());

      // It renders as Disable does today, not as a read-only field that also happens to be disabled.
      expect(input().disabled).toBe(true);
      expect(input()).not.toHaveAttribute('readonly');
      expect(widgetNode().className).toMatch(/\bdisabled\b/);
      expect(fieldBox().className).not.toMatch(/tj-input-readonly/);
      // Both states are still published, so the app can tell them apart.
      expect(harness.exposed().isReadOnly).toBe(true);
      expect(harness.exposed().isDisabled).toBe(true);
    },

    // Break this catches: leaving the Clear button on a read-only field — one click would empty it.
    async hidesClearButton() {
      harness.render({
        properties: { value: binding(initial), showClearBtn: binding('{{true}}'), readOnlyState: binding('{{true}}') },
      });
      await waitFor(() => expect(input()).toBeTruthy());

      expect(clearButton()).toBeNull();

      await harness.act('setReadOnly', false);
      await waitFor(() => expect(clearButton()).not.toBeNull());
    },
  };
}
