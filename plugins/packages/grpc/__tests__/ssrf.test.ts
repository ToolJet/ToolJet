/**
 * The gRPC connector dials a user-configured server. The address goes through ToolJet's SSRF policy before the
 * channel is built, and the channel dials the checked address (resolveSSRFSafeGrpcTarget, pinned in common's tests).
 */
import GRPC from '../lib';

const BLOCKED = /blocked/i;
const run = (url: string) =>
  new GRPC().run(
    { url, auth_type: 'none' } as any,
    { serviceName: 'internal.Secrets', rpc: 'Get', jsonMessage: '{}' } as any,
    'data-source-id'
  );

describe('gRPC connector SSRF protection', () => {
  const saved = { edition: process.env.TOOLJET_EDITION, enabled: process.env.SSRF_PROTECTION_ENABLED };
  afterEach(() => {
    if (saved.edition === undefined) delete process.env.TOOLJET_EDITION;
    else process.env.TOOLJET_EDITION = saved.edition;
    if (saved.enabled === undefined) delete process.env.SSRF_PROTECTION_ENABLED;
    else process.env.SSRF_PROTECTION_ENABLED = saved.enabled;
  });

  it('refuses the cloud metadata address on a self-hosted install', async () => {
    delete process.env.TOOLJET_EDITION;
    await expect(run('169.254.169.254:50051')).rejects.toThrow(BLOCKED);
  });

  it('refuses a gRPC URI scheme that would dial a local socket', async () => {
    delete process.env.TOOLJET_EDITION;
    await expect(run('unix:/var/run/docker.sock')).rejects.toThrow(/Invalid gRPC server address|blocked/);
  });

  it('refuses localhost on Cloud', async () => {
    process.env.TOOLJET_EDITION = 'cloud';
    await expect(run('localhost:50051')).rejects.toThrow(BLOCKED);
  });
});
