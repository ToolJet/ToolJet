import { getEditionSpecificSlice } from '@/modules/common/helpers/getEditionSpecificSlice';

// Comments are EE; CE gets an empty slice.
const createCommentsSlice = getEditionSpecificSlice('createCommentsSlice');

export { createCommentsSlice };
