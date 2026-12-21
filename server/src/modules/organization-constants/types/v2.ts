import { OrganizationConstantType } from '../constants';

// `managed` constants live in the database; `env` ones come from TOOLJET_*_CONSTANTS__* variables and can't be changed.
export type ConstantSourceV2 = 'managed' | 'env';

/** A constant named by a v2 route, from either source. */
export interface OrganizationConstantV2 {
  id: string;
  name: string;
  type: OrganizationConstantType;
  source: ConstantSourceV2;
  organizationId: string;
}
