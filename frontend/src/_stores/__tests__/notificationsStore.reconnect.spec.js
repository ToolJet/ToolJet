import { useNotificationsStore } from '@/_stores/notificationsStore';

jest.mock('@/_services/notifications.service', () => ({
  notificationsService: { list: jest.fn().mockResolvedValue({ data: { notifications: [] } }) },
}));
jest.mock('@/_components/NotificationCenter/detailAction', () => ({ detailAction: jest.fn() }));
jest.mock('@/_components/NotificationCenter/NotificationToast', () => ({ showNotificationToast: jest.fn() }));
jest.mock('@/_services/authentication.service', () => ({ authenticationService: { currentSessionValue: {} } }));

/** A WebSocket stand-in the test can close with a chosen code. */
class FakeSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static instances = [];
  readyState = FakeSocket.CONNECTING;
  listeners = {};
  constructor(url) {
    this.url = url;
    FakeSocket.instances.push(this);
  }
  addEventListener(type, fn) {
    this.listeners[type] = fn;
  }
  close() {}
  serverCloses(code) {
    this.readyState = 3;
    this.listeners.close?.({ code });
  }
}

describe('notificationsStore | live socket reconnects', () => {
  const realWebSocket = global.WebSocket;
  const actions = () => useNotificationsStore.getState().actions;

  beforeEach(() => {
    jest.useFakeTimers();
    FakeSocket.instances = [];
    global.WebSocket = FakeSocket;
  });

  afterEach(() => {
    actions().disconnect();
    jest.useRealTimers();
    global.WebSocket = realWebSocket;
  });

  it('should reconnect after the connection drops', () => {
    actions().connect();
    FakeSocket.instances[0].serverCloses(1006);

    jest.advanceTimersByTime(5000);

    expect(FakeSocket.instances).toHaveLength(2);
  });

  it('should not reconnect when the server refuses the session (code 4000)', () => {
    actions().connect();
    FakeSocket.instances[0].serverCloses(4000);

    jest.advanceTimersByTime(60000);

    expect(FakeSocket.instances).toHaveLength(1);
  });
});
