import React from 'react';
import { BUILD_MODE_LABELS } from './customTemplates';

// Tells visual-mode custom templates from React (Code mode) ones. Built-in templates are all visual and carry no tag.
export default function TemplateTag({ template }) {
  if (!template.isCustom) return null;
  return (
    <span
      className="tw-self-start tw-rounded tw-bg-interactive-hover tw-px-2 tw-py-0.5 tw-font-body-small tw-text-text-default"
      data-cy={`template-mode-tag-${template.buildMode}`}
    >
      {BUILD_MODE_LABELS[template.buildMode]}
    </span>
  );
}
