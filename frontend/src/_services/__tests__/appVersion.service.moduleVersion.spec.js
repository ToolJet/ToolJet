import '@/test/setupMsw';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/msw/server';
import { appVersionService } from '@/_services/appVersion.service';
import config from 'config';

describe('appVersionService.getModuleVersionData', () => {
  const seenUrls = [];

  beforeEach(() => {
    seenUrls.length = 0;
    server.use(
      http.get(`${config.apiUrl}/v2/apps/module/by-correlation/:id/version`, ({ request }) => {
        seenUrls.push(new URL(request.url));
        return HttpResponse.json({ id: 'v1' });
      })
    );
  });

  it('asks for the released version only when the released-app viewer says so', async () => {
    await appVersionService.getModuleVersionData('m1', '', 'view', 'parent1', true);

    expect(seenUrls[0].searchParams.get('releasedOnly')).toBe('true');
    expect(seenUrls[0].searchParams.get('parentAppId')).toBe('parent1');
    expect(seenUrls[0].searchParams.get('ref')).toBeNull();
  });

  it.each([[undefined], [false]])('leaves it out for the editor and previews (%s)', async (releasedOnly) => {
    await appVersionService.getModuleVersionData('m1', 'v2', 'edit', 'parent1', releasedOnly);

    expect(seenUrls[0].searchParams.has('releasedOnly')).toBe(false);
    expect(seenUrls[0].searchParams.get('ref')).toBe('v2');
  });
});
