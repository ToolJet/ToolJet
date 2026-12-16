import { http, HttpResponse } from 'msw';
import '@/test/setupMsw';
import { server } from '@/test/msw/server';
import { appEnvironmentService } from '../app_environment.service';

const API = 'http://localhost:3000/api';

describe('appEnvironmentService setup', () => {
  test('getSetup reads GET /app-environments/setup', async () => {
    server.use(http.get(`${API}/app-environments/setup`, () => HttpResponse.json({ licensed: true })));

    await expect(appEnvironmentService.getSetup()).resolves.toEqual({ licensed: true });
  });

  test('updateSetup sends the body to PUT /app-environments/setup', async () => {
    let received;
    server.use(
      http.put(`${API}/app-environments/setup`, async ({ request }) => {
        received = await request.json();
        return HttpResponse.json({ licensed: true });
      })
    );
    const body = { environments: [{ priority: 1, enabled: false }], editingEnabled: true };

    await expect(appEnvironmentService.updateSetup(body)).resolves.toEqual({ licensed: true });
    expect(received).toEqual(body);
  });
});
