import React from 'react';
import { act, fireEvent, render, screen } from '@/test/test-utils';
import useStore from '@/AppBuilder/_stores/store';
import { seedApp } from '@/test/app-builder/seed';
import { warningPreferences, WARNING_PREFERENCES_KEY } from '@/AppBuilder/CodeEditor/extensions/warningPreferences';
import BindingWarningControls from '../../BindingWarningControls';

const typo = {
  ruleId: 'unknown-key',
  level: 'warning',
  from: 2,
  to: 8,
  message: 'page has no nme',
  path: 'page.nme',
  ignorePath: 'page.nme',
};

afterEach(async () => {
  localStorage.removeItem(WARNING_PREFERENCES_KEY);
  await act(async () => warningPreferences.sync(null));
});

// Break this catches: the Debugger switch or Reset stops changing what the editors read.
test('switches Warnings off and resets the ignores of the open app', async () => {
  seedApp({});
  act(() => useStore.getState().setApp({ appId: 'app-1', buildMode: 'visual' }, 'canvas'));
  render(<BindingWarningControls />);
  const toggle = screen.getByRole('switch', { name: 'Binding warnings' });
  expect(toggle).toBeChecked();
  expect(screen.queryByRole('button', { name: 'Reset' })).not.toBeInTheDocument();

  await act(async () => warningPreferences.ignore('app-1', typo));
  expect(screen.getByText('1 ignored')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
  expect(screen.queryByText('1 ignored')).not.toBeInTheDocument();

  fireEvent.click(toggle);
  expect(warningPreferences.getSnapshot().warningsOn).toBe(false);
  expect(toggle).not.toBeChecked();
});
