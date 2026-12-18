/**
 * The built gRPC v2 connector against a real local gRPC server, with its .proto file fetched from a local URL.
 *
 * Runs under Node's test runner (`npm run test:integration`), not Jest: the connector's got 14 is ESM-only and
 * Jest swaps in got 11 for the unit tests. Here the production HTTP client fetches the proto and grpc-js opens a
 * real channel, so the SSRF policy is exercised where it actually runs: the channel dials the address the
 * policy checked, under the configured name. Requires `npm run build` first.
 */
import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createRequire } from 'node:module';
import grpc from '@grpc/grpc-js';
import protoLoader from '@grpc/proto-loader';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const Grpcv2 = require('../../dist/index.js').default;

const PROTO = `syntax = "proto3";
package internal;
service Secrets { rpc Get (GetRequest) returns (GetReply); }
message GetRequest { string name = 1; }
message GetReply { string value = 1; }
`;

let grpcServer;
let protoServer;
let grpcTarget;
let protoUrl;
const savedEdition = process.env.TOOLJET_EDITION;

before(async () => {
  // The server loads the same proto from disk; the connector fetches it over HTTP.
  const dir = mkdtempSync(join(tmpdir(), 'grpcv2-it-'));
  const protoPath = join(dir, 'internal.proto');
  writeFileSync(protoPath, PROTO);
  const definition = grpc.loadPackageDefinition(protoLoader.loadSync(protoPath));

  grpcServer = new grpc.Server();
  grpcServer.addService(definition.internal.Secrets.service, {
    Get: (call, callback) => callback(null, { value: `hello ${call.request.name}` }),
  });
  const port = await new Promise((resolve, reject) =>
    grpcServer.bindAsync('localhost:0', grpc.ServerCredentials.createInsecure(), (error, bound) =>
      error ? reject(error) : resolve(bound)
    )
  );
  grpcTarget = `localhost:${port}`;

  protoServer = http.createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/plain' });
    res.end(PROTO);
  });
  await new Promise((resolve) => protoServer.listen(0, 'localhost', resolve));
  protoUrl = `http://localhost:${protoServer.address().port}/internal.proto`;
});

after(async () => {
  grpcServer.forceShutdown();
  await new Promise((resolve) => protoServer.close(resolve));
});

afterEach(() => {
  if (savedEdition === undefined) delete process.env.TOOLJET_EDITION;
  else process.env.TOOLJET_EDITION = savedEdition;
});

const source = () => ({
  url: grpcTarget,
  proto_files: 'import_proto_file',
  proto_file_url: protoUrl,
  auth_type: 'none',
  ssl_enabled: false,
});

const call = () =>
  new Grpcv2().run(
    source(),
    { service: 'internal.Secrets', method: 'Get', raw_message: JSON.stringify({ name: 'tooljet' }) },
    'data-source-id',
    'updated-at'
  );

test('self-hosted: fetches the proto with the production HTTP client and calls the server on localhost through the checked address', async () => {
  delete process.env.TOOLJET_EDITION;

  const result = await call();

  assert.equal(result.status, 'ok');
  assert.deepEqual(result.data, { value: 'hello tooljet' });
});

test('Cloud: refuses the localhost proto URL and channel before connecting', async () => {
  process.env.TOOLJET_EDITION = 'cloud';

  await assert.rejects(call(), (error) => {
    assert.match(`${error.message} ${error.description ?? ''}`, /blocked/i);
    return true;
  });
});
