import { encodeObjectBody, isTextContentType } from '../lib/object-body';

const PDF = Buffer.from('%PDF-1.7\n%\xe2\xe3\xcf\xd3\n', 'latin1');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0xff]);

describe('isTextContentType', () => {
  it.each([
    ['text/plain', true],
    ['text/csv; charset=utf-8', true],
    ['application/json', true],
    ['Application/JSON', true],
    ['application/xml', true],
    ['application/javascript', true],
    ['application/x-yaml', true],
    ['application/pdf', false],
    ['image/png', false],
    ['application/octet-stream', false],
    [undefined, false],
    ['', false],
  ])('should treat %s as text: %s', (contentType, expected) => {
    expect(isTextContentType(contentType)).toBe(expected);
  });
});

describe('encodeObjectBody', () => {
  it('should keep a text object as a UTF-8 string', () => {
    expect(encodeObjectBody(Buffer.from('name,amount\nAcme,12', 'utf-8'), 'text/csv')).toEqual({
      Body: 'name,amount\nAcme,12',
      BodyEncoding: 'utf-8',
    });
  });

  it('should return a binary object as base64', () => {
    expect(encodeObjectBody(PDF, 'application/pdf')).toEqual({ Body: PDF.toString('base64'), BodyEncoding: 'base64' });
  });

  it('should return base64 for a binary content type even when the bytes happen to be valid UTF-8', () => {
    const bytes = Buffer.from('plain bytes', 'utf-8');
    expect(encodeObjectBody(bytes, 'application/octet-stream')).toEqual({
      Body: bytes.toString('base64'),
      BodyEncoding: 'base64',
    });
  });

  it('should decide from the bytes when there is no content type', () => {
    expect(encodeObjectBody(Buffer.from('héllo', 'utf-8'))).toEqual({ Body: 'héllo', BodyEncoding: 'utf-8' });
    expect(encodeObjectBody(PNG)).toEqual({ Body: PNG.toString('base64'), BodyEncoding: 'base64' });
  });

  it('should handle an empty object', () => {
    expect(encodeObjectBody(Buffer.alloc(0), 'application/pdf')).toEqual({ Body: '', BodyEncoding: 'base64' });
    expect(encodeObjectBody(Buffer.alloc(0))).toEqual({ Body: '', BodyEncoding: 'utf-8' });
  });
});
