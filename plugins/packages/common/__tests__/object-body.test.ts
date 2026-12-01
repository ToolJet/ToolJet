import { encodeObjectBody, isDeclaredBinary, isTextContentType } from '../lib/object-body';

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
    ['application/json; charset=utf-8', true],
    ['application/ld+json', true],
    ['application/vnd.api+json', true],
    ['image/svg+xml', true],
    ['application/x-ndjson', true],
    ['application/yaml', true],
    ['application/sql', true],
    ['application/pdf', false],
    ['application/pdf; name=a.pdf', false],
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

  it.each(['application/octet-stream', 'binary/octet-stream', 'Application/Octet-Stream; x=1', undefined])(
    'should sniff the bytes for %s: text as UTF-8, invalid UTF-8 as base64',
    (contentType) => {
      const csv = Buffer.from('a,b\n1,2', 'utf-8');
      expect(encodeObjectBody(csv, contentType)).toEqual({ Body: 'a,b\n1,2', BodyEncoding: 'utf-8' });
      expect(encodeObjectBody(PDF, contentType)).toEqual({ Body: PDF.toString('base64'), BodyEncoding: 'base64' });
    }
  );

  it.each(['application/ld+json', 'image/svg+xml', 'application/vnd.api+json', 'application/x-ndjson'])(
    'should read %s as text',
    (contentType) => {
      expect(encodeObjectBody(Buffer.from('{"a":1}', 'utf-8'), contentType)).toEqual({
        Body: '{"a":1}',
        BodyEncoding: 'utf-8',
      });
    }
  );

  it('should return base64 for a specific binary content type even when the bytes are valid UTF-8', () => {
    const bytes = Buffer.from('plain bytes', 'utf-8');
    expect(encodeObjectBody(bytes, 'application/pdf')).toEqual({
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

describe('isDeclaredBinary', () => {
  it.each([
    ['application/pdf', true],
    ['image/png; name=a.png', true],
    ['text/csv', false],
    ['application/ld+json', false],
    ['application/octet-stream', false],
    ['binary/octet-stream', false],
    [undefined, false],
    ['', false],
  ])('should treat %s as declared binary: %s', (contentType, expected) => {
    expect(isDeclaredBinary(contentType)).toBe(expected);
  });
});
