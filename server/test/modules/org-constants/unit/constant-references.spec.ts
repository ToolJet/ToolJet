/// <reference types="jest" />
import {
  CONSTANT_BLOCK_PATTERN,
  CONSTANT_REFERENCE_PATTERN,
  referencePrefix,
} from '@modules/organization-constants/helpers/constant-references';
import { OrganizationConstantType } from '@modules/organization-constants/constants';

// The same two patterns run in Postgres (regexp_matches, blocks first, then references inside each) and here, so the
// cases below pin both.
const referencesIn = (text: string): string[] =>
  [...text.matchAll(new RegExp(CONSTANT_BLOCK_PATTERN, 'g'))].flatMap((block) =>
    [...block[1].matchAll(new RegExp(CONSTANT_REFERENCE_PATTERN, 'g'))].map((m) => `${m[2]}.${m[3]}`)
  );

/** @group platform */
describe('constant references', () => {
  describe('CONSTANT_REFERENCE_PATTERN', () => {
    it.each([
      ['{{constants.API}}', ['constants.API']],
      ['{{secrets.API}}', ['secrets.API']],
      ['{{ constants.API }}', ['constants.API']],
      ['{{\tconstants.API\n}}', ['constants.API']],
      // stored JSON keeps whitespace as an escape
      ['{{\\tconstants.API\\n}}', ['constants.API']],
      ['{{\\nconstants.API\\r\\n }}', ['constants.API']],
      ['https://{{constants.HOST}}:{{constants.PORT}}/v1', ['constants.HOST', 'constants.PORT']],
      ["{{ 'a' + constants.API }}", ['constants.API']],
      ['{{constants.A}}{{secrets.B}}', ['constants.A', 'secrets.B']],
      ['{"text":"{{constants.API}}"}', ['constants.API']],
      ['{{constants._under_score9}}', ['constants._under_score9']],
      ["{{ constants.BASE + '/v1' }}", ['constants.BASE']],
      ['{{constants.BASE+"/v1"}}', ['constants.BASE']],
      ['{{ constants.A + constants.B }}', ['constants.A', 'constants.B']],
      ['{{constants.A+constants.B}}', ['constants.A', 'constants.B']],
      ['{{constants.A\\nconstants.B}}', ['constants.A', 'constants.B']],
      ['{{constants.API_URL}}/x', ['constants.API_URL']],
      ["'{{constants.A}} and {{constants.B}}'", ['constants.A', 'constants.B']],
      ['{{ secrets.KEY.trim() }}', ['secrets.KEY']],
      ['{{constants.API.length}}', ['constants.API']],
      ['{{constants.API.toLowerCase()}}', ['constants.API']],
      ["{{constants.API + 'x'}}", ['constants.API']],
      ['{{ fn(constants.A, secrets.B) }}', ['constants.A', 'secrets.B']],
      ['{{ [constants.A][0] }}', ['constants.A']],
      ['{{ (constants.A) }}', ['constants.A']],
      ['{{ constants.A ? secrets.A : constants.B }}', ['constants.A', 'secrets.A', 'constants.B']],
    ])('should find the references in %j', (text, expected) => {
      expect(referencesIn(text)).toEqual(expected);
    });

    it.each([
      ['text outside any block', 'constants.API and {{ 1 }} and secrets.API'],
      ['an identifier that extends the name with a digit', '{{constants.API2}}'],
      ['an identifier that extends the name with a dollar sign', '{{constants.API$x}}'],
      ['another object that ends in secrets', '{{notsecrets.API}}'],
      ['another identifier that ends in the prefix after text', '{{ a + myconstants.API }}'],
      ['a bare read', 'constants.API'],
      ['computed access', "{{constants['API']}}"],
      ['another object that ends in the prefix', '{{myconstants.API}}'],
      ['a property of another object', '{{globals.constants.API}}'],
      ['server globals', '{{globals.server.API}}'],
      ['an unclosed reference', '{{constants.API'],
      ['a different prefix', '{{variables.API}}'],
    ])('should not find %s', (_label, text) => {
      expect(referencesIn(text)).toEqual([]);
    });

    it('should capture the whole name, so API never matches API_URL or API2', () => {
      expect(referencesIn('{{constants.API_URL}}')).toEqual(['constants.API_URL']);
      expect(referencesIn('{{constants.API2 + constants.API}}')).toEqual(['constants.API2', 'constants.API']);
    });
  });

  describe('referencePrefix', () => {
    it('should map Global to constants and Secret to secrets', () => {
      expect(referencePrefix(OrganizationConstantType.GLOBAL)).toBe('constants');
      expect(referencePrefix(OrganizationConstantType.SECRET)).toBe('secrets');
    });

    it('should have no prefix for a Server constant, which is never scanned', () => {
      expect(referencePrefix(OrganizationConstantType.SERVER)).toBeNull();
    });
  });
});
