import { validateSync } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { CreateLibraryQueryDto, LIBRARY_OPTIONS_MAX_LENGTH } from '@modules/query-library/dto';
import { UpdateLibraryDraftDto } from '@modules/query-library/dto/lifecycle';
import { RunLibraryDraftDto } from '@modules/query-library/dto/execution';

// Every saved version keeps a copy of the draft's options, so their size is capped (the request limit is far higher).
describe('Library options size cap', () => {
  const optionsOfLength = (length: number) => ({ body: 'x'.repeat(length - JSON.stringify({ body: '' }).length) });
  const errorsFor = (type: new () => object, value: object) =>
    validateSync(plainToInstance(type, value), { whitelist: true, forbidNonWhitelisted: true }).flatMap((error) =>
      Object.keys(error.constraints ?? {})
    );
  const create = { name: 'q', kind: 'restapi', dataSourceId: null };

  it.each([
    ['a draft edit', UpdateLibraryDraftDto, {}],
    ['a new library query', CreateLibraryQueryDto, create],
  ])('should accept options at the cap and refuse one character more on %s', (_label, type, rest) => {
    expect(errorsFor(type, { ...rest, options: optionsOfLength(LIBRARY_OPTIONS_MAX_LENGTH) })).toEqual([]);
    expect(errorsFor(type, { ...rest, options: optionsOfLength(LIBRARY_OPTIONS_MAX_LENGTH + 1) })).toEqual([
      'maxJsonLength',
    ]);
  });

  // The editor and every run path read `inputs` as a list of { name, defaultValue }: another shape white-screens the
  // library page, so the API refuses it.
  describe('inputs shape', () => {
    const draftId = '11111111-1111-4111-8111-111111111111';
    it.each([
      ['a draft edit', UpdateLibraryDraftDto, {}],
      ['a new library query', CreateLibraryQueryDto, create],
      ['a draft run', RunLibraryDraftDto, { draftId }],
    ])('should refuse inputs that are not a list of named inputs on %s', (_label, type, rest) => {
      for (const inputs of [{ a: 1 }, 'a', [null], ['a'], [{ defaultValue: 1 }], [{ name: 3 }]])
        expect(errorsFor(type, { ...rest, options: { inputs } })).toEqual(['libraryInputs']);
      expect(
        errorsFor(type, { ...rest, options: { inputs: [{ name: 'a', defaultValue: '1' }, { name: '' }] } })
      ).toEqual([]);
      expect(errorsFor(type, { ...rest, options: { query: 'x' } })).toEqual([]);
    });
  });
});
