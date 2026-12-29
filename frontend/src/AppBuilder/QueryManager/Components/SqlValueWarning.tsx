import React from 'react';
import { TriangleAlert } from 'lucide-react';
import { FieldError } from '@/components/ui/Rocket/Field/Field';
import { sqlParametersDoc } from '../unquotedSqlValue';

type SqlValueWarningProps = { kind: string; hasSqlParameters: boolean };

// Shown under a SQL box with a {{ }} outside quotes. The query can still be saved and run.
const SqlValueWarning = ({ kind, hasSqlParameters }: SqlValueWarningProps) => (
  <FieldError
    role="status"
    className="tw-mt-1.5 tw-flex tw-items-start tw-gap-1.5 tw-text-[color:var(--editor-text-danger,var(--text-danger))]"
    data-cy="sql-value-warning"
  >
    <TriangleAlert className="tw-mt-0.5 tw-size-4 tw-shrink-0" aria-hidden="true" />
    <span>
      {
        'Security risk: a {{ }} outside quotes runs as part of your SQL, so app users could read, change or delete your data. '
      }
      {hasSqlParameters ? (
        <>
          Use SQL parameters instead.{' '}
          <a
            href={sqlParametersDoc(kind)}
            target="_blank"
            rel="noreferrer"
            className="tw-text-[color:var(--editor-text-danger,var(--text-danger))] tw-underline tw-underline-offset-4"
          >
            Learn more
          </a>
        </>
      ) : (
        'Put it in quotes, or write it as {{value ?? null}}.'
      )}
    </span>
  </FieldError>
);

export default SqlValueWarning;
