import '@testing-library/jest-dom';
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';

import { LimitReachingIndicator } from '../LimitReachingIndicator';

describe('LimitReachingIndicator', () => {
  test('shows the used count out of the total', () => {
    render(<LimitReachingIndicator current={9} total={10} />);

    expect(screen.getByText('9/10')).toBeInTheDocument();
  });

  test('has no Upgrade button unless onUpgrade is given', () => {
    render(<LimitReachingIndicator current={9} total={10} />);

    expect(screen.queryByRole('button', { name: 'Upgrade' })).not.toBeInTheDocument();
  });

  test('shows an Upgrade button that calls onUpgrade', () => {
    const onUpgrade = jest.fn();
    render(<LimitReachingIndicator current={9} total={10} onUpgrade={onUpgrade} />);

    fireEvent.click(screen.getByRole('button', { name: 'Upgrade' }));

    expect(onUpgrade).toHaveBeenCalledTimes(1);
  });

  test('lets the caller rename the Upgrade button', () => {
    render(<LimitReachingIndicator current={1} total={2} onUpgrade={jest.fn()} upgradeLabel="Get more" />);

    expect(screen.getByRole('button', { name: 'Get more' })).toBeInTheDocument();
  });

  test('shows the tooltip text when the count is hovered', async () => {
    render(<LimitReachingIndicator current={9} total={10} tooltip="You've used 9 of your 10 limit" />);

    fireEvent.focus(screen.getByText('9/10'));

    expect((await screen.findAllByText("You've used 9 of your 10 limit")).length).toBeGreaterThan(0);
  });
});
