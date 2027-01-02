import { withEditionSpecificComponent } from '@/modules/common/helpers/withEditionSpecificComponent';

// App tests run only for Code mode apps, which need the enterprise edition.
function BuildWithTestsSetting() {
  return null;
}

export default withEditionSpecificComponent(BuildWithTestsSetting, 'Appbuilder');
