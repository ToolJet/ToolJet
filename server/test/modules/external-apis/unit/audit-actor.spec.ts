/**
 * @group platform
 */

import { applyExternalApiActor, parseUserIdOrEmail } from '@modules/external-apis/helpers/audit-actor';

const USER_ID = '451fee00-a0a2-41cd-9a75-667de2dd67c4';
const ADMIN_ID = 'bcd067c6-c468-4926-a692-e419d0955b29';

describe('External API audit actor', () => {
  describe('parseUserIdOrEmail | Reading the tj-on-behalf-of value', () => {
    it.each([
      ['a user id', USER_ID, { id: USER_ID }],
      ['an email', 'jane@example.com', { email: 'jane@example.com' }],
      ['a mixed-case email, lowercased', 'Jane.Doe@Example.COM', { email: 'jane.doe@example.com' }],
      ['a value padded with spaces', `  ${USER_ID}  `, { id: USER_ID }],
    ])('should read %s', (_label, raw, expected) => {
      expect(parseUserIdOrEmail(raw)).toEqual(expected);
    });

    it.each([
      ['an empty string', ''],
      ['free text', 'not an id'],
      ['a value longer than an email can be', `${'a'.repeat(320)}@example.com`],
      ['two values joined by a duplicate header', `${USER_ID}, jane@example.com`],
      ['a non-string value', ['jane@example.com']],
      ['a missing value', undefined],
    ])('should reject %s', (_label, raw) => {
      expect(parseUserIdOrEmail(raw)).toBeNull();
    });
  });

  describe('applyExternalApiActor | Attributing an audit row', () => {
    const entry = { userId: ADMIN_ID, metadata: { changed: true } };

    it('should leave the row unchanged outside an External API request', () => {
      expect(applyExternalApiActor(entry, undefined)).toBe(entry);
    });

    it('should keep the admin and mark the row as made with the shared secret when no header is sent', () => {
      expect(applyExternalApiActor(entry, { authMethod: 'shared_secret' })).toEqual({
        userId: ADMIN_ID,
        metadata: { changed: true, externalApi: { authMethod: 'shared_secret' } },
      });
    });

    it('should attribute the row to the header user and keep the admin as the fallback actor', () => {
      const onBehalfOf = { id: USER_ID, email: 'jane@example.com' };

      expect(applyExternalApiActor(entry, { authMethod: 'shared_secret', onBehalfOf })).toEqual({
        userId: USER_ID,
        metadata: {
          changed: true,
          externalApi: { authMethod: 'shared_secret', onBehalfOf, asserted: true, fallbackActorId: ADMIN_ID },
        },
      });
    });
  });
});
