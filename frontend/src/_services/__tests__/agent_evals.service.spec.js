/**
 * @jest-environment node
 */

jest.mock('config', () => ({ apiUrl: 'http://localhost:3000' }), { virtual: true });
jest.mock('@/_helpers', () => ({
  authHeader: () => ({ Authorization: 'Bearer test' }),
  handleResponse: (res) => Promise.resolve(res),
}));

global.fetch = jest.fn(() => Promise.resolve({ ok: true }));

const { agentEvalsService } = require('../agent_evals.service');

const call = () => fetch.mock.calls[0];

beforeEach(() => fetch.mockClear());

describe('agentEvalsService', () => {
  it('lists suites', async () => {
    await agentEvalsService.list();
    expect(call()[0]).toBe('http://localhost:3000/agent-eval-suites');
    expect(call()[1].method).toBe('GET');
  });

  it('posts the import body to the cases/import route', async () => {
    await agentEvalsService.importCases('s1', { format: 'csv', text: 'a', dryRun: true });
    expect(call()[0]).toBe('http://localhost:3000/agent-eval-suites/s1/cases/import');
    expect(call()[1].method).toBe('POST');
    expect(JSON.parse(call()[1].body)).toEqual({ format: 'csv', text: 'a', dryRun: true });
  });

  it('cancels a run with an empty JSON body', async () => {
    await agentEvalsService.cancelRun('s1', 'r1');
    expect(call()[0]).toBe('http://localhost:3000/agent-eval-suites/s1/runs/r1/cancel');
    expect(call()[1].body).toBe('{}');
  });

  it('reads workflow agent nodes and model sources', async () => {
    await agentEvalsService.workflowAgentNodes('w1');
    expect(call()[0]).toBe('http://localhost:3000/agent-eval-suites/workflows/w1/agent-nodes');
    await agentEvalsService.modelSources();
    expect(fetch.mock.calls[1][0]).toBe('http://localhost:3000/agent-eval-suites/model-sources');
  });
});
