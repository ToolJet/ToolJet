import '@testing-library/jest-dom';
import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import ActionDialog from '../ActionDialog';

const submitActions = [{ label: 'Create app', onClick: jest.fn() }];

const renderDialog = (props) =>
  render(
    <ActionDialog open title="Create app" submitActions={submitActions} {...props}>
      <p>body</p>
    </ActionDialog>
  );

describe('ActionDialog footer', () => {
  test('shows Cancel on the left by default', () => {
    renderDialog();

    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create app' })).toBeInTheDocument();
  });

  test('shows footerStart in place of Cancel', () => {
    renderDialog({ footerStart: <span>9/10 used</span> });

    expect(screen.getByText('9/10 used')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create app' })).toBeInTheDocument();
  });

  test('falls back to Cancel when footerStart is a falsy condition', () => {
    renderDialog({ footerStart: false });

    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
  });

  test('keeps the submit actions when footerStart is set with showCancelButton off', () => {
    renderDialog({ footerStart: <span>9/10 used</span>, showCancelButton: false });

    expect(screen.getByText('9/10 used')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create app' })).toBeInTheDocument();
  });
});

describe('ActionDialog dismissal', () => {
  // ActionDialog is controlled, so Esc and outside click only close it if the caller handles the request.
  test('asks the caller to close on Escape', async () => {
    const handleOpenChange = jest.fn();
    renderDialog({ handleOpenChange });

    await userEvent.keyboard('{Escape}');

    expect(handleOpenChange).toHaveBeenCalledWith(false);
  });
});
