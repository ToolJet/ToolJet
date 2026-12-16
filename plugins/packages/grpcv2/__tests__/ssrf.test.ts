/**
 * gRPC v2 dials a user-configured server and can fetch a .proto file from a URL. Both go through ToolJet's
 * SSRF policy when they connect. Self-hosted installs can reach servers on the same host (loopback);
 * Cloud cannot.
 */
// gRPC v2 ships got 14, which is ESM-only and cannot load in Jest's CommonJS runtime. got 11 from the
// workspace root has the same beforeRedirect contract; the got-14 option shape is pinned in common's tests.
jest.mock('got', () => jest.requireActual('../../../node_modules/got'));

import * as http from 'http';
import { AddressInfo } from 'net';
import Grpcv2 from '../lib';
import { buildReflectionClient, loadProtoFromRemoteUrl, resolveGrpcTarget } from '../lib/operations';

const BLOCKED = /blocked/i;
const METADATA = '169.254.169.254';
const PROTO =
  'syntax = "proto3"; package internal; service Secrets { rpc Get (Empty) returns (Empty); } message Empty {}';

describe('gRPC v2 SSRF protection', () => {
  let server: http.Server;
  let port: number;

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      if (req.url.startsWith('/redirect')) {
        // An allowed host bouncing the fetch to the cloud metadata address.
        res.writeHead(302, { location: `http://${METADATA}/latest/meta-data/` });
        return res.end();
      }
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end(PROTO);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = (server.address() as AddressInfo).port;
  });

  afterAll(() => new Promise((resolve) => server.close(resolve)));

  const target = (url: string) => ({ url, ssl_enabled: false } as any);

  describe('on a self-hosted install', () => {
    // Target resolution only; dialling a real channel is covered by integration/channel.integration.test.mjs.
    it('resolves a loopback target unchanged', async () => {
      await expect(resolveGrpcTarget(target('127.0.0.1:50051'))).resolves.toBe('127.0.0.1:50051');
    });

    it('still loads a proto file from a loopback address', async () => {
      await expect(loadProtoFromRemoteUrl(`http://127.0.0.1:${port}/internal.proto`)).resolves.toHaveProperty([
        'internal.Secrets',
      ]);
    });

    it('refuses a channel to the cloud metadata address', async () => {
      await expect(
        buildReflectionClient({ ...target(`${METADATA}:50051`), proto_files: 'server_reflection' }, 'internal.Secrets')
      ).rejects.toThrow(BLOCKED);
    });

    it('fails the connection test for the cloud metadata address', async () => {
      const result = await new Grpcv2().testConnection({
        ...target(`${METADATA}:50051`),
        proto_files: 'server_reflection',
      });
      expect(result).toMatchObject({ status: 'failed', message: expect.stringMatching(BLOCKED) });
    });

    it('refuses a proto file redirect to the cloud metadata address', async () => {
      await expect(loadProtoFromRemoteUrl(`http://127.0.0.1:${port}/redirect`)).rejects.toThrow(BLOCKED);
    });
  });

  describe('on Cloud', () => {
    const edition = process.env.TOOLJET_EDITION;
    beforeEach(() => (process.env.TOOLJET_EDITION = 'cloud'));
    afterEach(() => {
      if (edition === undefined) delete process.env.TOOLJET_EDITION;
      else process.env.TOOLJET_EDITION = edition;
    });

    it('refuses a loopback address', async () => {
      await expect(resolveGrpcTarget(target('127.0.0.1:50051'))).rejects.toThrow(BLOCKED);
    });

    it('refuses a proto file on a loopback address', async () => {
      await expect(loadProtoFromRemoteUrl(`http://127.0.0.1:${port}/internal.proto`)).rejects.toThrow(BLOCKED);
    });
  });
});
