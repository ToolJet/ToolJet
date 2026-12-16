import { withEditionSpecificComponent } from '@/modules/common/helpers/withEditionSpecificComponent';

// Comments are EE: CE shows no rail item.
const CommentsIcon = () => null;

export default withEditionSpecificComponent(CommentsIcon, 'Comments');
