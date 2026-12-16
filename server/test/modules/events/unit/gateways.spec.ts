/**
 * Websocket gateway auth: Yjs holds early messages until auth finishes; failures close with 4000.
 *
 * @group platform
 */
import { EventEmitter } from 'events';

const mockSetup = jest.fn();
jest.mock('y-websocket/bin/utils', () => ({ setupWSConnection: (...args: unknown[]) => mockSetup(...args) }));
jest.mock('@modules/session/util.service', () => ({ SessionUtilService: class {} }));
jest.mock('@modules/logging/service', () => ({ TransactionLogger: class {} }));
jest.mock('@modules/redis/service', () => ({ RedisService: class {} }));

import { YjsGateway } from '@modules/events/yjs.gateway';
import { NotificationsGateway } from '@modules/events/notifications.gateway';

const OPEN = 1;
const socket = () => Object.assign(new EventEmitter(), { readyState: OPEN, close: jest.fn() });
const request = { headers: { cookie: 'tj_auth_token=t; app_id=app1' } };
const logger = { log: jest.fn(), error: jest.fn() };
const flush = () => new Promise((resolve) => setImmediate(resolve));

describe('YjsGateway', () => {
  beforeEach(() => mockSetup.mockReset());

  it('should replay messages received while auth was pending, after the Yjs handlers attach', async () => {
    let finishAuth: (value: unknown) => void;
    const authenticateSocket = jest.fn(() => new Promise((resolve) => (finishAuth = resolve)));
    const gateway = new YjsGateway({ authenticateSocket } as never, logger as never);
    const conn = socket();
    const seen: unknown[] = [];
    mockSetup.mockImplementation((c: EventEmitter) => c.on('message', (data: unknown) => seen.push(data)));

    gateway.handleConnection(conn, request);
    conn.emit('message', 'sync-step-1', true);
    finishAuth({ username: 'u1' });
    await flush();

    expect(authenticateSocket).toHaveBeenCalledWith('tj_auth_token=t; app_id=app1', 'app1');
    expect(seen).toEqual(['sync-step-1']);
    expect(conn.close).not.toHaveBeenCalled();
  });

  it('should close with 4000 and never set up Yjs when auth fails', async () => {
    const gateway = new YjsGateway({ authenticateSocket: jest.fn().mockResolvedValue(null) } as never, logger as never);
    const conn = socket();

    gateway.handleConnection(conn, request);
    await flush();

    expect(conn.close).toHaveBeenCalledWith(4000);
    expect(mockSetup).not.toHaveBeenCalled();
  });
});

describe('NotificationsGateway connection auth', () => {
  type Client = { close: jest.Mock; userId?: string };
  const gatewayFor = (authenticateSocket: jest.Mock) =>
    new NotificationsGateway({ authenticateSocket } as never, {} as never);

  it('should set userId only after auth succeeds', async () => {
    const client: Client = { close: jest.fn() };
    await gatewayFor(jest.fn().mockResolvedValue({ username: 'u1' })).handleConnection(client, request as never);
    expect(client.userId).toBe('u1');
  });

  it('should close with 4000 and set no userId when auth fails', async () => {
    const client: Client = { close: jest.fn() };
    await gatewayFor(jest.fn().mockResolvedValue(null)).handleConnection(client, request as never);
    expect(client.close).toHaveBeenCalledWith(4000);
    expect(client.userId).toBeUndefined();
  });
});
