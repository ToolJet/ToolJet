import React from 'react';

import { Button } from '@/components/ui/Button/Button';
import { InlineInfo } from '@/components/ui/Rocket/InlineInfo/InlineInfo';

interface SampleDataSourceCardProps {
  docLink: string;
}

// Page-layout body for the sample data source. The legacy modal keeps SampleDataSourceBody.
export default function SampleDataSourceCard({ docLink }: SampleDataSourceCardProps) {
  return (
    <section
      data-cy="sample-data-source-card"
      className="tw-flex tw-flex-col tw-gap-4 tw-rounded-large tw-border tw-border-solid tw-border-border-weak tw-p-6"
    >
      <div className="tw-flex tw-flex-col tw-gap-0.5">
        <h2 className="tw-m-0 tw-font-title-large tw-text-text-default">Sample datasource</h2>
        <p className="tw-m-0 tw-font-body-default tw-text-text-placeholder">
          This is a sample PostgreSQL data source which is included in your workspace by default to help you explore
          ToolJet&apos;s capabilities. If you don&apos;t have your own data source connected yet but want to get started
          right away, this is perfect for testing and learning.
        </p>
      </div>

      <InlineInfo
        type="info"
        variant="filled"
        description="This is a shared resource that may display varying data due to real-time updates from other users. It's intended for exploration only, not production use."
      />

      <div className="tw-flex tw-justify-end tw-px-4 tw-py-3">
        <Button
          isLucid
          variant="secondary"
          leadingIcon="file-text"
          onClick={() => window.open(docLink, '_blank', 'noopener,noreferrer')}
          data-cy="link-read-documentation"
        >
          Read documentation
        </Button>
      </div>
    </section>
  );
}
