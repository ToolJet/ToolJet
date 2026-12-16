import React from 'react';
import cx from 'classnames';
import { LockKeyhole } from 'lucide-react';

// Locked environment tab (no multi-environment licence), Figma 5822:20337.
export const EnvironmentLockIcon = ({ className }) => (
  <LockKeyhole
    size={12}
    color="var(--icon-warning)"
    aria-hidden="true"
    data-cy="locked-environment-icon"
    className={cx('tw-shrink-0', className)}
  />
);
