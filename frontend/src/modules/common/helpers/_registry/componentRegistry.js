import * as eeWorkflows from '@ee/modules/Workflows';
import * as eeStorage from '@ee/modules/Storage';

export const componentRegistry = {
  ee: {
    Workflows: eeWorkflows,
    Storage: eeStorage,
  },
  cloud: {},
};
