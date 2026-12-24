import { isForcedMobileViewer, isToolJetMobileApp } from '../isForcedMobileViewer';

const BROWSER_UA =
  'Mozilla/5.0 (Linux; Android 14; SM-X210; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/113.0 Safari/537.36';

describe('isForcedMobileViewer', () => {
  test('a normal browser without ?layout=mobile is not forced to mobile', () => {
    expect(isForcedMobileViewer({ search: '', userAgent: BROWSER_UA })).toBe(false);
  });

  test('?layout=mobile forces mobile', () => {
    expect(isForcedMobileViewer({ search: '?layout=mobile', userAgent: BROWSER_UA })).toBe(true);
  });

  test('the ToolJet mobile app forces mobile on a URL without ?layout=mobile', () => {
    expect(isForcedMobileViewer({ search: '?env=production', userAgent: `${BROWSER_UA} ToolJetMobile/1.0.1` })).toBe(
      true
    );
  });

  test('another layout value does not force mobile', () => {
    expect(isForcedMobileViewer({ search: '?layout=desktop', userAgent: BROWSER_UA })).toBe(false);
  });
});

describe('isToolJetMobileApp', () => {
  test('is true for the ToolJet mobile app', () => {
    expect(isToolJetMobileApp(`${BROWSER_UA} ToolJetMobile/1.0.1`)).toBe(true);
  });

  test('is false for a normal browser', () => {
    expect(isToolJetMobileApp(BROWSER_UA)).toBe(false);
  });
});
