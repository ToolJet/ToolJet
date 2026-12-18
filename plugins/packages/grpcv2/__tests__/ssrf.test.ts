/**
 * gRPC v2 dials a user-configured server and can fetch a .proto file from a URL. Both go through ToolJet's
 * SSRF policy when they connect, and a channel dials the address the policy checked. A server on the same host
 * is reachable as `localhost` on self-hosted CE (EE: only when the administrator allowlists it); Cloud never.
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
    await new Promise<void>((resolve) => server.listen(0, 'localhost', resolve));
    port = (server.address() as AddressInfo).port;
  });

  afterAll(() => new Promise((resolve) => server.close(resolve)));

  const target = (url: string) => ({ url, ssl_enabled: false } as any);

  describe('on a self-hosted CE install', () => {
    // Target resolution only; dialling a real channel is covered by integration/channel.integration.test.mjs.
    it('pins localhost to the checked loopback address and keeps the name for TLS and :authority', async () => {
      await expect(resolveGrpcTarget(target('localhost:50051'))).resolves.toEqual({
        address: expect.stringMatching(/^(127\.0\.0\.1|\[::1\]):50051$/),
        channelOptions: { 'grpc.default_authority': 'localhost:50051', 'grpc.ssl_target_name_override': 'localhost' },
      });
    });

    it('refuses a 127.0.0.1 literal, which is not on the default allowlist', async () => {
      await expect(resolveGrpcTarget(target('127.0.0.1:50051'))).rejects.toThrow(BLOCKED);
    });

    it('still loads a proto file from localhost', async () => {
      await expect(loadProtoFromRemoteUrl(`http://localhost:${port}/internal.proto`)).resolves.toHaveProperty([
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
      await expect(loadProtoFromRemoteUrl(`http://localhost:${port}/redirect`)).rejects.toThrow(BLOCKED);
    });
  });

  describe('on Cloud', () => {
    const edition = process.env.TOOLJET_EDITION;
    beforeEach(() => (process.env.TOOLJET_EDITION = 'cloud'));
    afterEach(() => {
      if (edition === undefined) delete process.env.TOOLJET_EDITION;
      else process.env.TOOLJET_EDITION = edition;
    });

    it('refuses a loopback address or localhost', async () => {
      await expect(resolveGrpcTarget(target('127.0.0.1:50051'))).rejects.toThrow(BLOCKED);
      await expect(resolveGrpcTarget(target('localhost:50051'))).rejects.toThrow(BLOCKED);
    });

    it('refuses a proto file on localhost', async () => {
      await expect(loadProtoFromRemoteUrl(`http://localhost:${port}/internal.proto`)).rejects.toThrow(BLOCKED);
    });
  });
});
