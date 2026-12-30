import React from 'react';
import { CodeXml } from 'lucide-react';

import { fetchEdition } from '@/modules/common/helpers/utils';

// Figma 5587-180234: marks code-mode (React) apps on the grid card; visual apps show no tag.
// React builder apps are EE only, so CE renders nothing.
export default function BuildModeTag() {
  if (fetchEdition() === 'ce') return null;

  return (
    <span className="tw-inline-flex tw-shrink-0 tw-items-center tw-gap-1 tw-rounded-full tw-bg-tag-weak tw-px-2 tw-py-0.5 tw-font-title-small tw-text-text-accent">
      <CodeXml size={12} aria-hidden />
      React
    </span>
  );
}
