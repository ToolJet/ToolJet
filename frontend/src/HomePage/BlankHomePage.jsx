import React from 'react';
import cx from 'classnames';
import Layout from '@/_ui/Layout';
import GetStartedHome from '../GetStarted/GetStartedHome';
import { withTranslation } from 'react-i18next';
import { withRouter } from '@/_hoc/withRouter';
import { useLicenseStore } from '@/_stores/licenseStore';
import { shallow } from 'zustand/shallow';
import { useHeaderSearchConfig } from '@/_hooks/useHeaderSearchConfig';
import './styles/get-started.scss';

class HomePageComponent extends React.Component {
  render() {
    const { isToolJetCloud } = this.props;
    return (
      <Layout
        switchDarkMode={this.props.switchDarkMode}
        darkMode={this.props.darkMode}
        collapseSidebar={true}
        showNewHeader
      >
        <div className="wrapper get-started-page">
          <GetStartedHome isToolJetCloud={isToolJetCloud} />
        </div>
      </Layout>
    );
  }
}

const withStore = (Component) => (props) => {
  // Nothing to search on the home page
  useHeaderSearchConfig({ hidden: true });
  const { featureAccess, featuresLoaded } = useLicenseStore(
    (state) => ({
      featureAccess: state.featureAccess,
      featuresLoaded: state.featuresLoaded,
    }),
    shallow
  );
  return <Component {...props} featureAccess={featureAccess} featuresLoaded={featuresLoaded} />;
};

const BlankHomePage = withTranslation()(withStore(withRouter(HomePageComponent)));

export default BlankHomePage;
