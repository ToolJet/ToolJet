import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { closeTestApp, getDefaultDataSource, initTestApp } from 'test-helper';
import { Credential } from '@entities/credential.entity';
import { DataSourcesUtilService } from '@modules/data-sources/util.service';
import { CredentialsService } from '@modules/encryption/services/credentials.service';

/** @group platform */
describe('DataSourcesUtilService.parseSourceOptions | credentials', () => {
  let app: INestApplication;

  beforeAll(async () => {
    ({ app } = await initTestApp());
  });

  afterAll(async () => {
    await closeTestApp(app);
  }, 60_000);

  const stored = async (value: string) => ({
    credential_id: (await app.get(CredentialsService, { strict: false }).create(value)).id,
    encrypted: true,
  });

  const parse = (options: Record<string, unknown>): Promise<Record<string, unknown>> =>
    app.get(DataSourcesUtilService, { strict: false }).parseSourceOptions(options, randomUUID(), randomUUID()) as any;

  it('gives every option its own secret, in option order', async () => {
    const password = await stored('p@ss');
    const options = {
      ssh_password: await stored(''),
      host: { value: 'db.example.com', encrypted: false, credential_id: randomUUID() },
      password,
      connection_string: await stored('postgres://x'),
      password_copy: password,
    };

    const parsed = await parse(options);

    expect(Object.entries(parsed)).toEqual([
      ['ssh_password', ''],
      ['host', 'db.example.com'],
      ['password', 'p@ss'],
      ['connection_string', 'postgres://x'],
      ['password_copy', 'p@ss'],
    ]);
  });

  it('reads all credentials with one statement', async () => {
    const options = { password: await stored('a'), ca_cert: await stored('b'), client_key: await stored('c') };
    const logger = getDefaultDataSource().logger;
    const statements: string[] = [];
    const spy = jest.spyOn(logger, 'logQuery').mockImplementation((query) => void statements.push(query));
    try {
      await parse(options);
    } finally {
      spy.mockRestore();
    }

    expect(statements).toHaveLength(1);
    expect(statements[0]).toContain('"credentials"');
  });

  it('sends no statement without encrypted options', async () => {
    const spy = jest.spyOn(getDefaultDataSource().logger, 'logQuery');
    try {
      await expect(parse({ host: { value: 'db.example.com' } })).resolves.toEqual({ host: 'db.example.com' });
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  it('fails when a credential no longer exists', async () => {
    const options = { password: await stored('a'), ca_cert: { credential_id: randomUUID(), encrypted: true } };

    await expect(parse(options)).rejects.toThrow('Credential not found');
  });

  it('leaves an encrypted option without a credential id empty', async () => {
    await stored('a');

    await expect(parse({ password: { encrypted: true } })).resolves.toEqual({ password: '' });
  });

  it('fails when a credential cannot be decrypted', async () => {
    const option = await stored('a');
    await getDefaultDataSource().manager.update(Credential, option.credential_id, { valueCiphertext: 'broken' });

    await expect(parse({ password: option })).rejects.toThrow();
  });
});
