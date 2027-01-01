import { getEditionSpecificHelper } from './getEditionSpecificHelper';
/** @type {{ captureEvent?: (event: string, properties: Record<string, unknown>) => void } | undefined} */
let posthogHelper;
try {
  posthogHelper = await getEditionSpecificHelper('posthog');
} catch (error) {
  console.error('Failed to load posthog helper:', error);
}
export default posthogHelper;
