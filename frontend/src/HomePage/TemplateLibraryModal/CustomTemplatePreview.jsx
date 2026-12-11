import React from 'react';
import { LayoutGrid } from 'lucide-react';
import { useTranslation } from 'react-i18next';

const SECTIONS = [
  ['pages', 'Pages'],
  ['widgets', 'Components'],
  ['tables', 'ToolJet Database tables'],
];

// Custom templates have no static HTML preview, so the details view lists what the template contains instead
export default function CustomTemplatePreview({ template }) {
  const { t } = useTranslation();
  return (
    <div
      className="tw-flex tw-min-w-0 tw-flex-1 tw-flex-col tw-gap-6 tw-overflow-y-auto tw-p-8"
      data-cy="custom-template-preview"
    >
      <LayoutGrid className="tw-size-10 tw-text-icon-default" aria-hidden="true" />
      {SECTIONS.map(([key, title]) =>
        template.metadata[key].length ? (
          <section key={key} className="tw-flex tw-flex-col tw-gap-2">
            <h4 className="tw-m-0 tw-font-title-default tw-text-text-default">
              {t(`homePage.templateLibraryModal.custom.${key}`, title)}
            </h4>
            <div className="tw-flex tw-flex-wrap tw-gap-2">
              {template.metadata[key].map((item) => (
                <span
                  key={item}
                  className="tw-rounded tw-bg-interactive-hover tw-px-2 tw-py-1 tw-font-body-default tw-text-text-default"
                >
                  {item}
                </span>
              ))}
            </div>
          </section>
        ) : null
      )}
    </div>
  );
}
