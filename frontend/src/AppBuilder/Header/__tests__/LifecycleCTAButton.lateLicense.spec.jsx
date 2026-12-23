import React from 'react';
import { screen } from '@testing-library/react';
import config from 'config';
import { AppBuilderTestSession } from '@/test/app-builder';
import { ModuleProvider } from '@/AppBuilder/_contexts/ModuleContext';
import LifecycleCTAButton from '../LifecycleCTAButton';

const environment = { id: 'dev', name: 'development', priority: 1, appVersionsCount: 1 };
const draft = { id: 'draft-a', name: 'v1', status: 'DRAFT', currentEnvironmentId: 'dev', versionType: 'version' };

describe('LifecycleCTAButton when the license arrives after mount', () => {
  it('shows the Git button instead of crashing once gitSync is licensed', async () => {
    const session = new AppBuilderTestSession({
      scenario: {
        surface: 'app-editor',
        capabilities: {
          network: [
            {
              url: `${config.apiUrl}/app-environments/init`,
              json: {
                environments: [environment],
                editorEnvironment: environment,
                editorVersion: draft,
                appVersionEnvironment: environment,
              },
            },
            { url: `${config.apiUrl}/license/access`, json: { gitSync: true } },
          ],
        },
      },
    });
    await session.store.act('setApp', { appId: 'app-1', appType: 'front-end', organizationId: 'org-1' });
    await session.store.act('init', draft.id);
    await session.store.act('setCurrentVersionId', draft.id);

    session.render(
      <ModuleProvider moduleId="canvas" appType="front-end">
        <LifecycleCTAButton />
      </ModuleProvider>
    );
    expect(screen.queryByRole('button', { name: 'Configure Git' })).not.toBeInTheDocument();

    await session.store.act('updateFeatureAccess');

    expect(await screen.findByRole('button', { name: 'Configure Git' })).toBeInTheDocument();
  });
});
