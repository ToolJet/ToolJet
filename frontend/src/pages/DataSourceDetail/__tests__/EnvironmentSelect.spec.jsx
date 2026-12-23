import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import EnvironmentSelect from '../components/EnvironmentSelect';

jest.mock('@/modules/common/helpers/utils', () => ({ fetchEdition: jest.fn(() => 'ee') }));

let mockFeatureAccess = { isLicenseValid: true, isExpired: false, multiEnvironment: true };

jest.mock('@/_stores/licenseStore', () => ({
  useLicenseStore: (selector) => selector({ featureAccess: mockFeatureAccess }),
}));

const environments = [
  { id: 'dev', name: 'development', priority: 1, enabled: true },
  { id: 'stg', name: 'staging', priority: 2, enabled: true },
  { id: 'prod', name: 'production', priority: 3, enabled: false },
];

const byCy = (value) => document.querySelector(`[data-cy="${value}"]`);

const setup = (onEnvironmentChange = jest.fn()) => {
  render(
    <EnvironmentSelect
      environments={environments}
      currentEnvironment={environments[1]}
      onEnvironmentChange={onEnvironmentChange}
    />
  );
  return onEnvironmentChange;
};

describe('EnvironmentSelect', () => {
  beforeEach(() => {
    mockFeatureAccess = { isLicenseValid: true, isExpired: false, multiEnvironment: true };
  });

  it('shows the current environment on the trigger', () => {
    setup();
    expect(byCy('environment-select').textContent).toContain('Staging');
  });

  it('marks the selected environment and locks the unavailable one', async () => {
    setup();
    await userEvent.click(byCy('environment-select'));

    expect(byCy('staging-label')).toHaveAttribute('aria-checked', 'true');
    expect(byCy('staging-label').querySelector('svg')).not.toBeNull();
    expect(byCy('development-label')).toHaveAttribute('aria-checked', 'false');
    expect(byCy('production-label')).toHaveAttribute('data-disabled');
    expect(screen.getByLabelText('Locked')).toBeInTheDocument();
  });

  it('switches environment on select', async () => {
    const onChange = setup();
    await userEvent.click(byCy('environment-select'));
    await userEvent.click(byCy('development-label'));
    expect(onChange).toHaveBeenCalledWith(environments[0]);
  });

  it('also locks enabled later environments on a trial license', async () => {
    mockFeatureAccess = {
      ...mockFeatureAccess,
      licenseStatus: { licenseType: 'trial', isExpired: false, isLicenseValid: true },
    };
    setup();
    await userEvent.click(byCy('environment-select'));

    expect(byCy('development-label').querySelector('[aria-label="Locked"]')).toBeNull();
    expect(byCy('staging-label').querySelector('[aria-label="Locked"]')).not.toBeNull();
    // Enabled, so still selectable.
    expect(byCy('staging-label')).not.toHaveAttribute('data-disabled');
  });
});
