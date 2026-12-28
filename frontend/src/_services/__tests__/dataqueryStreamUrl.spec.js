import { dataqueryService } from '@/_services/dataquery.service';
import config from 'config';

describe('dataqueryService.streamUrl', () => {
  it('uses the editor route with an environment, and the viewer route without', () => {
    expect(dataqueryService.streamUrl('q1', 'v1', 'e1', 'edit')).toBe(
      `${config.apiUrl}/data-queries/q1/versions/v1/stream/e1?mode=edit`
    );
    expect(dataqueryService.streamUrl('q1', 'v1', undefined, 'view')).toBe(`${config.apiUrl}/data-queries/q1/stream`);
    expect(dataqueryService.streamUrl('q1', 'v1', 'undefined', 'view')).toBe(`${config.apiUrl}/data-queries/q1/stream`);
    expect(dataqueryService.streamUrl('q1', undefined, 'e1', 'view')).toBe(`${config.apiUrl}/data-queries/q1/stream`);
  });
});
