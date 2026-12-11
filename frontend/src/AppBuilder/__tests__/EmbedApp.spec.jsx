import { setPatToken, getPatToken } from '../EmbedApp';

// The signed PAT must live in sessionStorage, never window.name (readable cross-origin).
describe('EmbedApp PAT token storage', () => {
  beforeEach(() => {
    setPatToken(null);
    sessionStorage.clear();
    window.name = '';
  });

  it('reads the PAT from sessionStorage across a same-tab redirect', () => {
    sessionStorage.setItem('tj_embed_pat', 'signed.pat.value');
    expect(getPatToken()).toBe('signed.pat.value');
  });

  it('ignores a token left in window.name (the cross-origin leak)', () => {
    window.name = 'signed.pat.value';
    expect(getPatToken()).toBeUndefined();
  });

  it('prefers the in-memory token when present', () => {
    setPatToken('in.memory');
    sessionStorage.setItem('tj_embed_pat', 'stale');
    expect(getPatToken()).toBe('in.memory');
  });
});
