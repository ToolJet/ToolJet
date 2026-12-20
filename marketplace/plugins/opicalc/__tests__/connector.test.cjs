const test = require('node:test');
const assert = require('node:assert/strict');
const OpiCalc = require('../dist/index.js').default;

test('reference operations use the fixed host and key header', async () => {
  const seen = [];
  const original = global.fetch;
  global.fetch = async (url, options) => {
    seen.push([new URL(url), options]);
    return { ok: true, json: async () => ({ data: [] }) };
  };
  try {
    const plugin = new OpiCalc();
    const source = { api_key: 'synthetic-test-key' };
    await plugin.run(source, { operation: 'search_drugs', query: 'amoxicillin' });
    await plugin.run(source, { operation: 'get_drug', slug: 'amoxicillin' });
    await plugin.run(source, { operation: 'check_interaction', drug1: 'aspirin', drug2: 'warfarin' });
    await plugin.run(source, { operation: 'search_guidelines', query: 'hypertension' });
    await plugin.run(source, { operation: 'list_calculators', query: 'egfr' });
    assert.equal((await plugin.testConnection(source)).status, 'ok');
    assert.deepEqual(seen.map(([url]) => url.pathname), [
      '/api/v1/drugs/search', '/api/v1/drugs/amoxicillin', '/api/v1/drugs/interactions',
      '/api/v1/guidelines', '/api/v1/calculators', '/api/v1/usage',
    ]);
    for (const [url, options] of seen) {
      assert.equal(url.origin, 'https://www.opicalc.com');
      assert.equal(options.headers['X-API-Key'], source.api_key);
      assert.equal(options.redirect, 'error');
    }
  } finally {
    global.fetch = original;
  }
});

test('rejects missing keys, invalid slugs and unknown operations', async () => {
  const plugin = new OpiCalc();
  await assert.rejects(plugin.run({}, { operation: 'search_drugs' }));
  await assert.rejects(plugin.run({ api_key: 'test' }, { operation: 'get_drug', slug: '../usage' }));
  await assert.rejects(plugin.run({ api_key: 'test' }, { operation: 'unknown' }));
  assert.equal((await plugin.testConnection({})).status, 'failed');
});

test('reports API failures without exposing the key', async () => {
  const original = global.fetch;
  global.fetch = async () => ({ ok: false, status: 401 });
  try {
    await assert.rejects(new OpiCalc().run({ api_key: 'secret' }, { operation: 'search_drugs' }),
      error => error.description.includes('401') && !JSON.stringify(error).includes('secret'));
  } finally {
    global.fetch = original;
  }
});
