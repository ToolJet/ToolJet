import { QueryError, QueryResult, QueryService, resolveSSRFSafeGrpcTarget } from '@tooljet-plugins/common';
import { SourceOptions, QueryOptions } from './types';

import * as grpc from '@grpc/grpc-js';
import * as protoLoader from '@grpc/proto-loader';

export default class GRPC implements QueryService {
  async run(sourceOptions: SourceOptions, queryOptions: QueryOptions, dataSourceId: string): Promise<QueryResult> {
    const { serviceName, rpc } = queryOptions;

    if (!sourceOptions.url) {
      throw new QueryError('Missing URL', {}, {});
    }

    // The SSRF policy: the channel dials the address the policy checked, never the raw URL.
    const target = await resolveSSRFSafeGrpcTarget(sourceOptions.url, false);

    const cwd = process.cwd();
    const rootDir = cwd.split('/').slice(0, -1).join('/');
    const protoFilePath = `${rootDir}/protos/service.proto`;

    const options: protoLoader.Options = {
      keepCase: true,
      longs: String,
      enums: String,
      defaults: true,
      oneofs: true,
    };

    const authType = sourceOptions.auth_type || 'none';

    const grpcObj: any = protoLoader.loadSync(protoFilePath, options);
    const Service: any = grpc.loadPackageDefinition(grpcObj)[serviceName];

    const clientStub: any = new Service(target.address, grpc.credentials.createInsecure(), target.channelOptions);

    const metadata = new grpc.Metadata();

    if (authType === 'basic') {
      metadata.add('username', sourceOptions.username);
      metadata.add('password', sourceOptions.password);
    }

    if (authType === 'bearer') {
      metadata.add('Authorization', `Bearer ${sourceOptions.bearer_token}`);
    }

    if (authType === 'api_key') {
      metadata.add(sourceOptions.grpc_apikey_key, sourceOptions.grpc_apikey_value);
    }

    let jsonMessage = {};
    if (queryOptions.jsonMessage) {
      try {
        jsonMessage = JSON.parse(queryOptions.jsonMessage);
      } catch (e) {
        throw new QueryError('Invalid JSON message', {}, {});
      }
    }

    const result = await new Promise((resolve, reject) => {
      clientStub[rpc](jsonMessage, metadata, (err: any, response: any) => {
        if (err) {
          reject(err);
        }
        resolve(response);
      });
    }).catch((err) => {
      throw new QueryError(err.message, {}, {});
    });

    return {
      status: 'ok',
      data: result as any,
    };
  }
}
