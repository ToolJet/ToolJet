/// <reference types="jest" />
import {
  CONSTANT_BLOCK_PATTERN,
  CONSTANT_EXPRESSION_PATTERN,
  CONSTANT_REFERENCE_PATTERN,
  CONSTANT_STORED_NAME_PATTERN,
  referencePrefix,
} from '@modules/organization-constants/helpers/constant-references';
import { OrganizationConstantType } from '@modules/organization-constants/constants';

// The same two patterns run in Postgres (regexp_matches, blocks first, then references inside each) and here, so the
// cases below pin both.
const referencesIn = (text: string): string[] =>
  [...text.matchAll(new RegExp(CONSTANT_EXPRESSION_PATTERN, 'g'))].flatMap((block) =>
    [...block[1].matchAll(new RegExp(CONSTANT_REFERENCE_PATTERN, 'g'))].map((m) => `${m[2]}.${m[3]}`)
  );

// The backend resolver reads a whole block `{{constants.<name>}}` as one key, so a name outside the identifier set that
// a rename allowed (`API-HOST`) is still found by this second pass.
const storedNamesIn = (text: string): string[] =>
  [...text.matchAll(new RegExp(CONSTANT_BLOCK_PATTERN, 'g'))].flatMap((block) =>
    [...block[1].matchAll(new RegExp(CONSTANT_STORED_NAME_PATTERN, 'g'))].map((m) => `${m[2]}.${m[3]}`)
  );

/** @group platform */
describe('constant references', () => {
  describe('CONSTANT_REFERENCE_PATTERN', () => {
    it.each([
      ['{{constants.API}}', ['constants.API']],
      ['{{ [{a:{b:1}}, {c: constants.API}] }}', ['constants.API']],
      ['{{({a:{b:1}}).a.b + constants.API}}', ['constants.API']],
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
      ['{{ constants . API }}', ['constants.API']],
      ['{{ secrets . KEY }}', ['secrets.KEY']],
      ['{{constants .API}}', ['constants.API']],
      ['{{constants. API}}', ['constants.API']],
      ['{{ constants?.API }}', ['constants.API']],
      ['{{ secrets?.KEY.trim() }}', ['secrets.KEY']],
      ['{{ constants ?. API + 1 }}', ['constants.API']],
      ['{{constants\\n.API}}', ['constants.API']],
      ['{{constants.\\n  API}}', ['constants.API']],
    ])('should find the references in %j', (text, expected) => {
      expect(referencesIn(text)).toEqual(expected);
    });

    it.each([
      ['text outside any block', 'constants.API and {{ 1 }} and secrets.API'],
      ['a name followed by a dollar sign', '{{constants.API$x}}'],
      ['another object that ends in secrets', '{{notsecrets.API}}'],
      ['another identifier that ends in the prefix after text', '{{ a + myconstants.API }}'],
      ['a bare read', 'constants.API'],
      ['computed access', "{{constants['API']}}"],
      ['another object that ends in the prefix', '{{myconstants.API}}'],
      ['a property of another object', '{{globals.constants.API}}'],
      ['server globals', '{{globals.server.API}}'],
      ['an unclosed reference', '{{constants.API'],
      ['a different prefix', '{{variables.API}}'],
      ['a spaced property of another object', '{{ globals.constants . API }}'],
      ['an optional chain on another object', '{{ x?.constants?.API }}'],
      ['a spaced name that continues an identifier', '{{ constants . API$x }}'],
      ['a prefix with no property access', '{{ constants API }}'],
      ['a ternary question mark with no dot', '{{ constants ? API : 1 }}'],
    ])('should not find %s', (_label, text) => {
      expect(referencesIn(text)).toEqual([]);
    });

    it('should capture the whole name, so API never matches API_URL or API2', () => {
      expect(referencesIn('{{constants.API_URL}}')).toEqual(['constants.API_URL']);
      expect(referencesIn('{{constants.API2 + constants.API}}')).toEqual(['constants.API2', 'constants.API']);
      expect(referencesIn('{{ constants . API_URL }}')).toEqual(['constants.API_URL']);
      expect(referencesIn('{{ constants?.API2 + constants . API }}')).toEqual(['constants.API2', 'constants.API']);
    });

    it('should stay linear on pathological input', () => {
      const long = `{{${' '.repeat(50000)}constants${' \t'.repeat(25000)}x}}`;
      const lots = `{{${'constants'.repeat(5000)}${' '.repeat(5000)}?${'.'.repeat(5000)}}}`;
      const start = Date.now();
      expect(referencesIn(long)).toEqual([]);
      expect(referencesIn(lots)).toEqual([]);
      expect(Date.now() - start).toBeLessThan(1000);
    });
  });

  describe('CONSTANT_STORED_NAME_PATTERN', () => {
    it.each([
      ['{{constants.API-HOST}}', ['constants.API-HOST']],
      ['{{secrets.my key.v2}}', ['secrets.my key.v2']],
      ['{{constants.API}}', ['constants.API']],
      ['a {{constants.A-B}} b {{secrets.C-D}}', ['constants.A-B', 'secrets.C-D']],
    ])('should read the whole key of %j', (text, expected) => {
      expect(storedNamesIn(text)).toEqual(expected);
    });

    it.each([
      ['whitespace after the braces, which the resolver does not read', '{{ constants.API-HOST }}'],
      ['text outside a block', 'constants.API-HOST'],
      ['another object', '{{globals.constants.API-HOST}}'],
    ])('should not read %s', (_label, text) => {
      expect(storedNamesIn(text)).toEqual([]);
    });
  });

  // PostgreSQL 13 rejects a negated class escape inside a bracket expression.
  it.each([
    CONSTANT_BLOCK_PATTERN,
    CONSTANT_EXPRESSION_PATTERN,
    CONSTANT_REFERENCE_PATTERN,
    CONSTANT_STORED_NAME_PATTERN,
  ])('should be a pattern PostgreSQL 13 accepts: %s', (pattern) => {
    expect(pattern).not.toMatch(/\[(?:\\.|[^\]\\])*\\[SDW]/);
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
