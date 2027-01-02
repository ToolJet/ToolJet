/// <reference types="jest" />
import { NotificationsGateway } from '@modules/events/notifications.gateway';

/** @group events */
describe('NotificationsGateway — redis-message relay', () => {
  type Ctor = ConstructorParameters<typeof NotificationsGateway>;
  const authenticate = jest.fn();
  const socketAuthService = { authenticate } as unknown as Ctor[0];
  const redisService = {} as unknown as Ctor[1];

  // relay is private; reach it via a typed cast without exposing test-only surface.
  type WithRelay = { relay(raw: string): void; server: { clients: Set<unknown> } };

  const makeClient = (userId: string, readyState = 1 /* OPEN */, workspaceId?: string) => ({
    userId,
    readyState,
    workspaceId,
    send: jest.fn(),
  });

  let gateway: NotificationsGateway;
  let asRelay: WithRelay;

  beforeEach(() => {
    gateway = new NotificationsGateway(socketAuthService, redisService);
    asRelay = gateway as unknown as WithRelay;
  });

  it('sends only to open sockets whose userId matches the target', () => {
    const target = makeClient('u1');
    const other = makeClient('u2');
    const closed = makeClient('u1', 3 /* CLOSED */);
    asRelay.server = { clients: new Set([target, other, closed]) };

    asRelay.relay(JSON.stringify({ userId: 'u1', notification: { recipientId: 'r1', title: 'x' } }));

    expect(target.send).toHaveBeenCalledTimes(1);
    const frame = JSON.parse(target.send.mock.calls[0][0]);
    expect(frame).toMatchObject({ event: 'notification', data: { recipientId: 'r1' } });
    expect(other.send).not.toHaveBeenCalled();
    expect(closed.send).not.toHaveBeenCalled();
  });

  it('passes the toast flag through to the ws frame, defaulting to false', () => {
    const client = makeClient('u1');
    asRelay.server = { clients: new Set([client]) };

    asRelay.relay(JSON.stringify({ userId: 'u1', toast: true, notification: { recipientId: 'r1' } }));
    asRelay.relay(JSON.stringify({ userId: 'u1', notification: { recipientId: 'r2' } }));

    expect(JSON.parse(client.send.mock.calls[0][0]).toast).toBe(true);
    expect(JSON.parse(client.send.mock.calls[1][0]).toast).toBe(false);
  });

  it('ignores malformed frames and messages without a userId', () => {
    const client = makeClient('u1');
    asRelay.server = { clients: new Set([client]) };

    expect(() => asRelay.relay('not-json')).not.toThrow();
    asRelay.relay(JSON.stringify({ notification: { recipientId: 'r1' } })); // no userId
    expect(client.send).not.toHaveBeenCalled();
  });

  it('relays to a custom-domain socket only the notifications of that workspace', () => {
    const scoped = makeClient('u1', 1, 'ws-a');
    asRelay.server = { clients: new Set([scoped]) };

    asRelay.relay(JSON.stringify({ userId: 'u1', notification: { recipientId: 'r1', organizationId: 'ws-b' } }));
    asRelay.relay(JSON.stringify({ userId: 'u1', notification: { recipientId: 'r2', organizationId: 'ws-a' } }));

    expect(scoped.send).toHaveBeenCalledTimes(1);
    expect(JSON.parse(scoped.send.mock.calls[0][0]).data).toMatchObject({ recipientId: 'r2' });
  });
});

describe('NotificationsGateway — connection auth', () => {
  type Ctor = ConstructorParameters<typeof NotificationsGateway>;
  const authenticate = jest.fn();
  const gateway = new NotificationsGateway({ authenticate } as unknown as Ctor[0], {} as unknown as Ctor[1]);
  const request = { headers: {} } as never;

  afterEach(() => jest.resetAllMocks());

  it('should close with 4000 when the socket auth refuses the session', async () => {
    authenticate.mockResolvedValue(null);
    const client = { close: jest.fn() };

    await gateway.handleConnection(client, request);

    expect(client.close).toHaveBeenCalledWith(4000);
  });

  it('should bind the socket to the authenticated user and origin workspace', async () => {
    authenticate.mockResolvedValue({ userId: 'u1', originWorkspaceId: 'ws-a' });
    const client = { close: jest.fn() } as { close: jest.Mock; userId?: string; workspaceId?: string };

    await gateway.handleConnection(client, request);

    expect(client).toMatchObject({ userId: 'u1', workspaceId: 'ws-a' });
    expect(client.close).not.toHaveBeenCalled();
  });
});
