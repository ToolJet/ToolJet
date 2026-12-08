import React from 'react';
import Layout from '@/_ui/Layout';
import GetStartedHome from '../GetStarted/GetStartedHome';
import { useHeaderSearchConfig } from '@/_hooks/useHeaderSearchConfig';
import './styles/get-started.scss';

// The workspace switcher lives in the new header, same as the other dashboard pages.
export default function BlankHomePage({ switchDarkMode, darkMode, isToolJetCloud }) {
  useHeaderSearchConfig({ hidden: true });

  return (
    <Layout switchDarkMode={switchDarkMode} darkMode={darkMode} showNewHeader>
      <div className="wrapper get-started-page">
        <GetStartedHome isToolJetCloud={isToolJetCloud} />
      </div>
    </Layout>
  );
}
