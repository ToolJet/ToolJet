'use strict';

const { isEmpty, sanitizeSortPairs, sanitizeSearchParams, sanitizeCookies } = require('../lib/utils.helper');

describe('utils.helper', () => {
  describe('isEmpty', () => {
    it('returns true for nullish, empty strings, and whitespace-only strings', () => {
      expect(isEmpty(undefined)).toBe(true);
      expect(isEmpty(null)).toBe(true);
      expect(isEmpty('')).toBe(true);
      expect(isEmpty(' ')).toBe(true);
      expect(isEmpty('\t\n ')).toBe(true);
    });

    it('returns true for empty arrays, empty plain objects, null-prototype objects, and empty Maps/Sets', () => {
      expect(isEmpty([])).toBe(true);
      expect(isEmpty({})).toBe(true);
      expect(isEmpty(Object.create(null))).toBe(true);
      expect(isEmpty(new Map())).toBe(true);
      expect(isEmpty(new Set())).toBe(true);
    });

    it('returns false for numbers including 0, -0, NaN and numeric strings', () => {
      expect(isEmpty(0)).toBe(false);
      expect(isEmpty(-0)).toBe(false);
      expect(isEmpty(123)).toBe(false);
      expect(isEmpty(-42.5)).toBe(false);
      expect(isEmpty(NaN)).toBe(false);
      expect(isEmpty('0')).toBe(false);
      expect(isEmpty('123')).toBe(false);
      expect(isEmpty(' 0 ')).toBe(false);
      expect(isEmpty('abc')).toBe(false);
    });

    it('returns false for booleans, BigInt, symbols, and functions', () => {
      expect(isEmpty(true)).toBe(false);
      expect(isEmpty(false)).toBe(false);
      expect(isEmpty(BigInt(0))).toBe(false);
      expect(isEmpty(BigInt(123))).toBe(false);
      expect(isEmpty(Symbol('key'))).toBe(false);
      expect(isEmpty(() => {})).toBe(false);
    });

    it('returns false for populated arrays, plain objects, and populated Maps/Sets', () => {
      expect(isEmpty(['value'])).toBe(false);
      expect(isEmpty([0])).toBe(false);
      expect(isEmpty([null])).toBe(false);
      expect(isEmpty({ key: 'value' })).toBe(false);
      expect(isEmpty({ count: 0 })).toBe(false);
      expect(isEmpty(Object.assign(Object.create(null), { id: 0 }))).toBe(false);
      expect(isEmpty(new Map([['a', 1]]))).toBe(false);
      expect(isEmpty(new Set([0]))).toBe(false);
    });

    it('returns false for Date, RegExp, Error, binary buffers, and custom class instances', () => {
      class EmptyClass {}
      class PopulatedClass {
        constructor() {
          this.x = 1;
        }
      }

      expect(isEmpty(new Date())).toBe(false);
      expect(isEmpty(new RegExp(''))).toBe(false);
      expect(isEmpty(new Error('fail'))).toBe(false);
      expect(isEmpty(Buffer.alloc(0))).toBe(false);
      expect(isEmpty(Buffer.from('1'))).toBe(false);
      expect(isEmpty(new Uint8Array(0))).toBe(false);
      expect(isEmpty(new Uint8Array([1]))).toBe(false);
      expect(isEmpty(new EmptyClass())).toBe(false);
      expect(isEmpty(new PopulatedClass())).toBe(false);
    });

    it('rejects Symbol.toStringTag-spoofed and prototype-spoofed Map/Set lookalikes safely', () => {
      const spoofedMap = { [Symbol.toStringTag]: 'Map' };
      const spoofedMapZero = { [Symbol.toStringTag]: 'Map', size: 0 };
      const spoofedSetZero = { [Symbol.toStringTag]: 'Set', size: 0 };
      const spoofedThrowingSize = {
        [Symbol.toStringTag]: 'Map',
        get size() {
          throw new Error('should not invoke user getter');
        },
      };
      const protoOnlyMap = Object.create(Map.prototype);
      const protoOnlySet = Object.create(Set.prototype);

      expect(isEmpty(spoofedMap)).toBe(false);
      expect(isEmpty(spoofedMapZero)).toBe(false);
      expect(isEmpty(spoofedSetZero)).toBe(false);
      expect(isEmpty(spoofedThrowingSize)).toBe(false);
      expect(isEmpty(protoOnlyMap)).toBe(false);
      expect(isEmpty(protoOnlySet)).toBe(false);
    });

    it('handles throwing Symbol.toStringTag getters and custom Symbol.toStringTag objects safely', () => {
      const throwingPlain = {
        get [Symbol.toStringTag]() {
          throw new Error('throwing Symbol.toStringTag getter');
        },
      };
      const throwingNullProto = Object.create(null, {
        [Symbol.toStringTag]: {
          get() {
            throw new Error('throwing Symbol.toStringTag getter on null-proto');
          },
        },
      });
      class ThrowingClass {
        get [Symbol.toStringTag]() {
          throw new Error('throwing Symbol.toStringTag getter on class');
        }
      }
      class ThrowingTagMap extends Map {
        get [Symbol.toStringTag]() {
          throw new Error('throwing Symbol.toStringTag getter on Map');
        }
      }
      const customTagEmpty = { [Symbol.toStringTag]: 'Custom' };
      const customTagPopulated = { [Symbol.toStringTag]: 'Custom', key: 'value' };

      expect(isEmpty(throwingPlain)).toBe(false);
      expect(isEmpty(throwingNullProto)).toBe(false);
      expect(isEmpty(new ThrowingClass())).toBe(false);
      expect(isEmpty(new ThrowingTagMap())).toBe(true);
      expect(isEmpty(new ThrowingTagMap([['a', 1]]))).toBe(false);
      expect(isEmpty(customTagEmpty)).toBe(false);
      expect(isEmpty(customTagPopulated)).toBe(false);
    });

    it('handles custom-tagged Map/Set subclasses correctly', () => {
      class TaggedMap extends Map {
        get [Symbol.toStringTag]() {
          return 'TaggedMap';
        }
      }
      class TaggedSet extends Set {
        get [Symbol.toStringTag]() {
          return 'TaggedSet';
        }
      }

      expect(isEmpty(new TaggedMap())).toBe(true);
      expect(isEmpty(new TaggedMap([['k', 'v']]))).toBe(false);
      expect(isEmpty(new TaggedSet())).toBe(true);
      expect(isEmpty(new TaggedSet([0]))).toBe(false);
    });

    it('handles cross-realm plain objects, null-prototype objects, Map, and Set instances safely', () => {
      const vm = require('vm');

      expect(isEmpty(vm.runInNewContext('({})'))).toBe(true);
      expect(isEmpty(vm.runInNewContext('({ key: "value" })'))).toBe(false);
      expect(isEmpty(vm.runInNewContext('Object.create(null)'))).toBe(true);
      expect(isEmpty(vm.runInNewContext('new Map()'))).toBe(true);
      expect(isEmpty(vm.runInNewContext('new Map([["a", 1]])'))).toBe(false);
      expect(isEmpty(vm.runInNewContext('new Set()'))).toBe(true);
      expect(isEmpty(vm.runInNewContext('new Set([0])'))).toBe(false);
    });

    it('rejects Object.prototype and spoofed Object constructor prototypes safely', () => {
      const vm = require('vm');

      const Shorthand = { Object() {} }.Object;
      Shorthand.prototype = Object.create(null);
      Shorthand.prototype.constructor = Shorthand;
      Shorthand.prototype.hasOwnProperty = () => false;

      const CustomObject = function Object() {};
      CustomObject.prototype = Object.create(null);
      CustomObject.prototype.constructor = CustomObject;
      CustomObject.prototype.hasOwnProperty = () => false;

      const NonEnumFakeObject = function Object() {};
      NonEnumFakeObject.prototype = Object.create(null);
      Object.defineProperty(NonEnumFakeObject.prototype, 'constructor', {
        value: NonEnumFakeObject,
        writable: true,
        enumerable: false,
        configurable: true,
      });
      Object.defineProperty(NonEnumFakeObject.prototype, 'hasOwnProperty', {
        value: Object.prototype.hasOwnProperty,
        writable: true,
        enumerable: false,
        configurable: true,
      });

      const FakeClassObject = { Object: class Object {} }.Object;
      FakeClassObject.prototype.constructor = FakeClassObject;

      expect(isEmpty(Object.prototype)).toBe(false);
      expect(isEmpty(vm.runInNewContext('Object.prototype'))).toBe(false);
      expect(isEmpty(Object.create(Shorthand.prototype))).toBe(false);
      expect(isEmpty(new CustomObject())).toBe(false);
      expect(isEmpty(new NonEnumFakeObject())).toBe(false);
      expect(isEmpty(new FakeClassObject())).toBe(false);
    });

    it('rejects objects with inherited custom/throwing Symbol.toStringTag or custom null-prototype chains', () => {
      const protoWithTag = { [Symbol.toStringTag]: 'CustomProto' };
      const objWithProtoTag = Object.create(protoWithTag);

      const nullProtoWithTag = Object.assign(Object.create(null), { [Symbol.toStringTag]: 'NullProtoTag' });
      const objWithNullProtoTag = Object.create(nullProtoWithTag);

      const protoWithThrowingTag = {
        get [Symbol.toStringTag]() {
          throw new Error('inherited throwing tag');
        },
      };
      const objWithThrowingProtoTag = Object.create(protoWithThrowingTag);

      const nullProtoWithThrowingTag = Object.create(null, {
        [Symbol.toStringTag]: {
          get() {
            throw new Error('inherited throwing tag on null-proto');
          },
        },
      });
      const objWithThrowingNullProtoTag = Object.create(nullProtoWithThrowingTag);

      const customNullChain = Object.create(Object.create(null));
      function NullBase() {}
      NullBase.prototype = Object.create(null);
      NullBase.prototype.constructor = NullBase;
      const nullCtorInstance = new NullBase();

      expect(isEmpty(objWithProtoTag)).toBe(false);
      expect(isEmpty(objWithNullProtoTag)).toBe(false);
      expect(isEmpty(objWithThrowingProtoTag)).toBe(false);
      expect(isEmpty(objWithThrowingNullProtoTag)).toBe(false);
      expect(isEmpty(customNullChain)).toBe(false);
      expect(isEmpty(nullCtorInstance)).toBe(false);
    });
  });

  describe('sanitizeSortPairs', () => {
    it('preserves numeric and numeric-string sort fields while dropping empty entries', () => {
      const result = sanitizeSortPairs([
        ['0', 'asc'],
        ['123', 'desc'],
        [1, 'asc'],
        ['name', 'asc'],
        ['', 'asc'],
        ['field', ''],
        ['field', '   '],
        ['field', null],
        ['field', []],
        ['field', {}],
      ]);

      expect(result).toEqual([
        ['0', 'asc'],
        ['123', 'desc'],
        [1, 'asc'],
        ['name', 'asc'],
      ]);
    });
  });

  describe('sanitizeSearchParams', () => {
    it('preserves numeric, boolean, and keyed-container pairs while dropping blank pairs', () => {
      const result = sanitizeSearchParams(
        {
          url_params: [
            ['0', 'sourceVal'],
            ['', '   '],
            [null, undefined],
          ],
        },
        {
          url_params: [
            ['0', '99'],
            ['page', 0],
            ['flag', false],
            ['active', true],
            ['big', BigInt(5)],
            ['items', []],
            ['meta', {}],
            ['', ''],
            [' ', undefined],
            ['', []],
          ],
        },
        true
      );

      expect(result).toEqual([
        ['0', '99'],
        ['page', 0],
        ['flag', false],
        ['active', true],
        ['big', BigInt(5)],
        ['items', []],
        ['meta', {}],
        ['0', 'sourceVal'],
      ]);
    });

    it('ignores sourceOptions when hasDataSource is false', () => {
      const result = sanitizeSearchParams(
        { url_params: [['fromSource', '1']] },
        { url_params: [['0', 0], ['', '']] },
        false
      );

      expect(result).toEqual([['0', 0]]);
    });
  });

  describe('sanitizeCookies', () => {
    it('preserves numeric and boolean cookie pairs while filtering blank rows', () => {
      const result = sanitizeCookies(
        { cookies: [['fromSource', 'ok']] },
        {
          cookies: [
            ['0', 0],
            ['consent', false],
            ['flag', true],
            ['big', BigInt(1)],
            ['', ''],
            ['  ', null],
            ['removed', ''],
          ],
        },
        true
      );

      expect(result).toEqual({
        0: 0,
        consent: false,
        flag: true,
        big: BigInt(1),
        fromSource: 'ok',
      });
    });

    it('handles hasDataSource=false with numeric and boolean cookies', () => {
      const result = sanitizeCookies(
        { cookies: [['ignored', '1']] },
        {
          cookies: [
            ['0', 'val'],
            ['zero', 0],
            ['enabled', false],
            ['', ''],
          ],
        },
        false
      );

      expect(result).toEqual({
        0: 'val',
        zero: 0,
        enabled: false,
      });
    });
  });
});
