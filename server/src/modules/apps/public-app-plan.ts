import { getTooljetEdition } from '@helpers/utils.helper';
import { TOOLJET_EDITIONS } from '@modules/app/constants';
import { LICENSE_FIELD } from '@modules/licensing/constants';
import { LicenseTermsService } from '@modules/licensing/interfaces/IService';

/**
 * Whether a workspace's public apps may be reached without signing in. Cloud gates it on the
 * plan; self-hosted editions always allow it. Opening a public app (ValidatePublicAppGuard) and
 * listing public apps in the All Apps menu both ask this, so the two stay one rule.
 */
export async function isPublicAppAllowed(
  licenseTermsService: LicenseTermsService,
  organizationId: string
): Promise<boolean> {
  if (getTooljetEdition() !== TOOLJET_EDITIONS.Cloud) return true;
  return !!(await licenseTermsService.getLicenseTerms(LICENSE_FIELD.PUBLIC_APP, organizationId));
}
