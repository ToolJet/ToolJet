import React from 'react';
import Footer from '@theme-original/DocItem/Footer';
import { useDoc, useDocsVersion } from '@docusaurus/plugin-content-docs/client';
import NeedHelp from '@site/src/components/NeedHelp';

// Older versions keep the "Need Help?" sections written in their pages.
const VERSIONS_WITH_HELP_BAR = ['4.0.0-LTS'];

/**
 * Adds the "Need help?" bar to the end of every docs page.
 * To leave it off a page, set `hide_need_help: true` in its front matter.
 */
export default function FooterWrapper(props) {
  const { frontMatter } = useDoc();
  const { version } = useDocsVersion();
  const showHelp = VERSIONS_WITH_HELP_BAR.includes(version) && !frontMatter.hide_need_help;
  return (
    <>
      {showHelp && <NeedHelp />}
      <Footer {...props} />
    </>
  );
}
