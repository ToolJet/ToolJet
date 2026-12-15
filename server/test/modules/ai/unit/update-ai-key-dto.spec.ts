/** @group platform */
import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UpdateAiKeyDto } from '@modules/ai/dto/update-ai-key.dto';

const check = async (payload: object) => {
  const dto = plainToInstance(UpdateAiKeyDto, payload);
  const errors = await validate(dto, { whitelist: true });
  return { dto, errors };
};

// The pipe main.ts installs globally: a field without a decorator is dropped here exactly as in a request.
const pipe = new ValidationPipe({ whitelist: true, transform: true });
const throughPipe = (body: object): Promise<UpdateAiKeyDto> =>
  pipe.transform(body, { type: 'body', metatype: UpdateAiKeyDto });

// What the LLM key page saves for an OpenAI-compatible endpoint. A header row without a value keeps the saved one.
const compatiblePayload = {
  licenseType: 'selfhostai',
  useEnvironmentConfig: false,
  provider: 'openai_compatible',
  baseUrl: 'http://127.0.0.1:9137/v1',
  model: 'local/sample-model',
  authType: 'bearer',
  headers: [{ name: 'x-sample-tenant', value: 'sample-tenant-value' }, { name: 'x-sample-kept' }],
  apikey: 'sample-credential',
};

// What the switch back to managed credits sends. The service refuses it if any other key is present.
const recoveryPayload = {
  licenseType: 'credits',
  provider: 'tooljet_managed',
  useEnvironmentConfig: false,
  confirmPrivateEndpointRemoval: true,
};

describe('UpdateAiKeyDto', () => {
  it('accepts the payload the BYOK page sends and keeps every field', async () => {
    const payload = {
      apikey: 'sk-test',
      licenseType: 'byok',
      useEnvironmentConfig: false,
      provider: 'openrouter',
      model: 'some/model',
      modelContextWindow: 128000,
    };

    const { dto, errors } = await check(payload);

    expect(errors).toHaveLength(0);
    expect(dto).toMatchObject(payload);
  });

  it('accepts the environment-config toggle payload (empty key, no provider)', async () => {
    const payload = { apikey: '', licenseType: 'byok', useEnvironmentConfig: true };

    const { dto, errors } = await check(payload);

    expect(errors).toHaveLength(0);
    expect(dto).toMatchObject(payload);
  });

  it('accepts a missing or null modelContextWindow, which the page can send for an unknown model', async () => {
    expect((await check({ licenseType: 'byok', modelContextWindow: null })).errors).toHaveLength(0);
    expect((await check({ licenseType: 'byok' })).errors).toHaveLength(0);
  });

  it('leaves licenseType and provider values to the service, so its existing error messages still apply', async () => {
    expect((await check({ licenseType: 'not-a-type', provider: 'not-a-provider' })).errors).toHaveLength(0);
  });

  it('rejects a key that is not a string instead of letting it crash the service', async () => {
    const { errors } = await check({ licenseType: 'byok', apikey: { nested: true } });

    expect(errors.map((error) => error.property)).toContain('apikey');
  });

  it('rejects a non-boolean useEnvironmentConfig', async () => {
    const { errors } = await check({ licenseType: 'byok', useEnvironmentConfig: 'yes' });

    expect(errors.map((error) => error.property)).toContain('useEnvironmentConfig');
  });

  describe('through the global ValidationPipe', () => {
    it.each([
      [
        'a BYOK key with a model',
        {
          apikey: 'sk-test',
          licenseType: 'byok',
          useEnvironmentConfig: false,
          provider: 'openrouter',
          model: 'some/model',
          modelContextWindow: 128000,
        },
      ],
      [
        'a model edit that keeps the stored key',
        { licenseType: 'selfhostai', useEnvironmentConfig: false, provider: 'openrouter', model: 'some/model' },
      ],
      ['turning environment config on', { apikey: '', licenseType: 'byok', useEnvironmentConfig: true }],
      [
        'turning environment config off',
        { apikey: '', licenseType: 'byok', useEnvironmentConfig: false, provider: 'anthropic' },
      ],
      ['an OpenAI-compatible endpoint', compatiblePayload],
      [
        'an OpenAI-compatible endpoint without authentication',
        { ...compatiblePayload, authType: 'none', headers: [], apikey: undefined },
      ],
      [
        'an OpenAI-compatible endpoint with a custom auth header',
        { ...compatiblePayload, authType: 'custom', headerName: 'x-sample-ticket', headers: undefined },
      ],
      ['the switch back to managed credits', recoveryPayload],
    ])('keeps every field of %s', async (_flow, payload) => {
      const body = JSON.parse(JSON.stringify(payload));

      const dto = await throughPipe(body);

      expect(Object.keys(dto).sort()).toEqual(Object.keys(body).sort());
      expect(dto).toEqual(body);
    });

    it('keeps the OpenAI-compatible endpoint fields the service needs to save it', async () => {
      const dto = await throughPipe(compatiblePayload);

      expect(dto).toMatchObject({
        provider: 'openai_compatible',
        baseUrl: compatiblePayload.baseUrl,
        authType: 'bearer',
        model: compatiblePayload.model,
        apikey: compatiblePayload.apikey,
      });
      expect(dto.headers).toEqual(compatiblePayload.headers);
      // A missing value, not an undefined one, tells the service to reuse the saved header value.
      expect(dto.headers[1]).not.toHaveProperty('value');
    });

    it('strips unknown fields, including unknown keys inside a header row', async () => {
      const dto = await throughPipe({
        ...compatiblePayload,
        unexpected: 'dropped',
        headers: [{ name: 'x-sample-tenant', value: 'sample-tenant-value', note: 'dropped' }],
      });

      expect(dto).not.toHaveProperty('unexpected');
      expect(dto.headers).toEqual([{ name: 'x-sample-tenant', value: 'sample-tenant-value' }]);
    });

    it('leaves authType values and the confirmation value to the service, so its error messages still apply', async () => {
      await expect(throughPipe({ ...compatiblePayload, authType: 'not-a-method' })).resolves.toMatchObject({
        authType: 'not-a-method',
      });
      await expect(throughPipe({ ...recoveryPayload, confirmPrivateEndpointRemoval: false })).resolves.toMatchObject({
        confirmPrivateEndpointRemoval: false,
      });
    });

    it('passes null endpoint fields through to the service unchanged', async () => {
      const dto = await throughPipe({ ...compatiblePayload, baseUrl: null, headers: null, headerName: null });

      expect(dto).toMatchObject({ baseUrl: null, headers: null, headerName: null });
    });

    it('does not check endpoint fields on other saves, which ignore them', async () => {
      const body = {
        apikey: 'sk-test',
        licenseType: 'byok',
        provider: 'openai',
        baseUrl: 9137,
        authType: true,
        headerName: 7,
        headers: 'ignored',
      };

      await expect(throughPipe(body)).resolves.toMatchObject({ provider: 'openai', apikey: 'sk-test' });
    });

    it('checks headerName only for custom-header authentication, the one mode that reads it', async () => {
      await expect(throughPipe({ ...compatiblePayload, headerName: 7 })).resolves.toMatchObject({ authType: 'bearer' });
    });

    it.each([
      ['a baseUrl that is not a string', { baseUrl: 9137 }],
      ['an authType that is not a string', { authType: true }],
      ['a headerName that is not a string', { authType: 'custom', headerName: ['x-sample-ticket'] }],
      ['headers that are not a list', { headers: { name: 'x-sample-tenant' } }],
      ['a header row that is not an object', { headers: ['x-sample-tenant'] }],
      ['a header row that is a list', { headers: [[]] }],
      ['header rows wrapped in a list', { headers: [[{ name: 'x-sample-tenant', value: 'sample' }]] }],
      ['a header name that is not a string', { headers: [{ name: 7, value: 'sample' }] }],
      ['a header value that is not a string', { headers: [{ name: 'x-sample-tenant', value: { nested: true } }] }],
      ['a confirmation that is not a boolean', { confirmPrivateEndpointRemoval: 'true' }],
    ])('rejects %s', async (_case, fields) => {
      await expect(throughPipe({ ...compatiblePayload, ...fields })).rejects.toBeInstanceOf(BadRequestException);
    });
  });
});
