import { withEditionSpecificComponent } from '@/modules/common/helpers/withEditionSpecificComponent';

// App tests run only for Code mode apps, which need the enterprise edition.
function TestsTab() {
  return null;
}

export default withEditionSpecificComponent(TestsTab, 'Appbuilder');
