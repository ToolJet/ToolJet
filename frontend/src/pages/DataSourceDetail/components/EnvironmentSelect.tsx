import React from 'react';
import { LockKeyhole } from 'lucide-react';

import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/Button/Button';
import { useLicenseStore } from '@/_stores/licenseStore';
import { fetchEdition } from '@/modules/common/helpers/utils';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent as RocketDropdownMenuContent,
  DropdownMenuRadioGroup as RocketDropdownMenuRadioGroup,
  DropdownMenuRadioItem as RocketDropdownMenuRadioItem,
} from '@/components/ui/Rocket/DropdownMenu/DropdownMenu';
import Tooltip from '@/components/ui/Rocket/Tooltip';

import type { DataSourceEnvironment } from '@/modules/dataSources/components/DataSourceManager/DataSourceManager';

// The Rocket primitives are untyped JS whose inferred props omit className and children, so loosen them once here.
const DropdownMenuContent = RocketDropdownMenuContent as React.ComponentType<Record<string, unknown>>;
const DropdownMenuRadioGroup = RocketDropdownMenuRadioGroup as React.ComponentType<Record<string, unknown>>;
const DropdownMenuRadioItem = RocketDropdownMenuRadioItem as React.ComponentType<Record<string, unknown>>;

interface EnvironmentSelectProps {
  environments: Array<DataSourceEnvironment & { enabled?: boolean }>;
  currentEnvironment?: DataSourceEnvironment | null;
  onEnvironmentChange: (environment: DataSourceEnvironment) => void;
}

interface LicenseFeatureAccess {
  isLicenseValid?: boolean;
  isExpired?: boolean;
  multiEnvironment?: boolean;
  licenseStatus?: { licenseType?: string; isExpired?: boolean; isLicenseValid?: boolean };
}

const capitalize = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);

// Development is the accent colour; every later environment shares the warning colour, as in the design.
const environmentDotClass = (environment?: DataSourceEnvironment | null) =>
  environment?.name === 'development' ? 'tw-bg-icon-accent' : 'tw-bg-icon-warning';

function EnvironmentDot({ environment }: { environment?: DataSourceEnvironment | null }) {
  return <span aria-hidden className={cn('tw-size-2 tw-shrink-0 tw-rounded-full', environmentDotClass(environment))} />;
}

export default function EnvironmentSelect({
  environments,
  currentEnvironment,
  onEnvironmentChange,
}: EnvironmentSelectProps) {
  const featureAccess = useLicenseStore((state: { featureAccess: LicenseFeatureAccess | null }) => state.featureAccess);
  const lockedMessage =
    !featureAccess?.isLicenseValid || featureAccess?.isExpired
      ? 'Multi-environments are available only in paid plans'
      : 'Multi-environments are not included in your current plan';
  const isTrial = featureAccess?.licenseStatus?.licenseType === 'trial';
  const isTrialLicenseValid =
    !featureAccess?.licenseStatus?.isExpired && !!featureAccess?.licenseStatus?.isLicenseValid;
  const trialMessage = 'Multi-environments is a paid plan feature';

  const handleValueChange = (id: string) => {
    const environment = environments.find((env) => env.id === id);
    if (environment && environment.enabled !== false) onEnvironmentChange(environment);
  };

  const edition = fetchEdition();

  if (edition === 'ce') return <></>;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button isLucid variant="secondary" trailingIcon="chevron-down" data-cy="environment-select">
          <EnvironmentDot environment={currentEnvironment} />
          {capitalize(currentEnvironment?.name ?? '')}
        </Button>
      </DropdownMenuTrigger>

      <DropdownMenuContent
        align="end"
        className="tw-w-48 tw-rounded-[10px] tw-border-border-weak tw-p-1 tw-shadow-[shadow:var(--elevation-400-box-shadow)]"
      >
        <DropdownMenuRadioGroup value={currentEnvironment?.id ?? ''} onValueChange={handleValueChange}>
          {environments.map((env) => {
            const isLocked = env.enabled === false;
            // Later environments stay locked-looking on trial or without the feature, even when enabled.
            const showLock = isLocked || ((env.priority ?? 0) > 1 && (!featureAccess?.multiEnvironment || isTrial));
            const tooltipMessage = isLocked ? lockedMessage : isTrial && isTrialLicenseValid ? trialMessage : undefined;

            const item = (
              <DropdownMenuRadioItem
                value={env.id}
                disabled={isLocked}
                data-cy={`${env.name}-label`}
                // Only the label dims when locked, so the lock keeps its colour.
                className="tw-h-8 tw-gap-2 tw-pl-8 tw-pr-2 tw-font-body-default data-[disabled]:tw-opacity-100"
              >
                <span className={cn('tw-flex tw-items-center tw-gap-2', isLocked && 'tw-opacity-50')}>
                  <EnvironmentDot environment={env} />
                  {capitalize(env.name)}
                </span>
                {showLock && <LockKeyhole aria-label="Locked" size={14} className="tw-ml-auto tw-text-icon-warning" />}
              </DropdownMenuRadioItem>
            );

            return (
              <Tooltip arrow key={env.id} content={tooltipMessage}>
                {/* Block wrapper: the disabled item ignores pointer events, so the tooltip hangs off this div. */}
                <div>{item}</div>
              </Tooltip>
            );
          })}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
