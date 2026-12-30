import config from 'config';
import { authHeader } from '@/_helpers';

export const TESTS_BLOCK_RELEASE = 'TESTS_BLOCK_RELEASE';

/** Publish anyway: records the override for this version's current code (App tests). */
export const overrideTests = (appId, versionId) =>
  fetch(`${config.apiUrl}/code-mode-source/${appId}/versions/${versionId}/tests/override`, {
    method: 'POST',
    credentials: 'include',
    headers: { ...authHeader(), 'Content-Type': 'application/json' },
    body: '{}',
  }).then((response) => {
    if (!response.ok) throw new Error('Publish anyway is not allowed');
  });
