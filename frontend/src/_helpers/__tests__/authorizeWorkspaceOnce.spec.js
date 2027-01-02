const mockAuthorize = jest.fn(() => Promise.resolve());
jest.mock('@/_helpers/authorizeWorkspace', () => ({ authorizeWorkspace: (...args) => mockAuthorize(...args) }));

describe('authorizeWorkspaceOnce', () => {
  beforeEach(() => {
    jest.resetModules();
    mockAuthorize.mockClear();
  });

  test('runs the session check once and shares the promise', () => {
    const { authorizeWorkspaceOnce } = require('../authorizeWorkspaceOnce');

    const first = authorizeWorkspaceOnce();
    const second = authorizeWorkspaceOnce();

    expect(mockAuthorize).toHaveBeenCalledTimes(1);
    expect(second).toBe(first);
  });
});
