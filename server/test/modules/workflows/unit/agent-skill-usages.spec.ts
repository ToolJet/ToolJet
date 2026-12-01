/// <reference types="jest" />
import { findAgentSkillUsage } from '@modules/workflows/helpers/agent-skill-usages';

/** @group workflows */

const agent = (label: string, options: Record<string, unknown>) => ({
  id: `n-${label}`,
  type: 'agent',
  data: { label, options },
});

describe('findAgentSkillUsage', () => {
  it('should find a skill pasted in the system prompt, the user prompt or a document row', () => {
    const definition = {
      nodes: [
        agent('sys', { systemPrompt: 'Follow {{skills.invoice_rules}}' }),
        agent('user', { userPrompt: '{{ skills.invoice_rules + "\\n" }}' }),
        agent('doc', { documents: ['{{skills.invoice_rules}}'] }),
      ],
    };

    expect(findAgentSkillUsage(definition, 'invoice_rules')).toEqual(['sys', 'user', 'doc']);
  });

  it('should name the node by its canvas name, then its label, then its id', () => {
    const options = { skills: ['invoice_rules'] };
    const definition = {
      nodes: [
        { id: 'n1', type: 'agent', data: { label: 'Agent', nodeName: 'agent1', options } },
        { id: 'n2', type: 'agent', data: { label: 'Agent', options } },
        { id: 'n3', type: 'agent', data: { options } },
      ],
    };

    expect(findAgentSkillUsage(definition, 'invoice_rules')).toEqual(['agent1', 'Agent', 'n3']);
  });

  it('should find a skill on the load list', () => {
    expect(findAgentSkillUsage({ nodes: [agent('a', { skills: ['invoice_rules'] })] }, 'invoice_rules')).toEqual(['a']);
  });

  it.each([
    ['optional chaining', '{{skills?.invoice_rules}}'],
    ['single-quoted brackets', "{{skills['invoice_rules']}}"],
    ['double-quoted brackets', '{{skills["invoice_rules"]}}'],
    ['optional brackets', "{{skills?.['invoice_rules']}}"],
  ])('should find a skill pasted with %s', (_form, prompt) => {
    expect(findAgentSkillUsage({ nodes: [agent('a', { systemPrompt: prompt })] }, 'invoice_rules')).toEqual(['a']);
  });

  it('should not match brackets with mismatched quotes or a longer name', () => {
    const definition = {
      nodes: [agent('a', { systemPrompt: `{{skills['invoice_rules"]}} {{skills['invoice_rules_v2']}}` })],
    };

    expect(findAgentSkillUsage(definition, 'invoice_rules')).toEqual([]);
  });

  it('should not match a longer name that starts the same', () => {
    const definition = { nodes: [agent('a', { systemPrompt: '{{skills.invoice_rules_v2}}' })] };

    expect(findAgentSkillUsage(definition, 'invoice_rules')).toEqual([]);
  });

  it('should ignore nodes that are not Agent nodes', () => {
    const definition = { nodes: [{ id: 'q', type: 'query', data: { label: 'q', options: { skills: ['x'] } } }] };

    expect(findAgentSkillUsage(definition, 'x')).toEqual([]);
  });

  it('should list a node once and fall back to its id without a label', () => {
    const definition = {
      nodes: [{ id: 'n1', type: 'agent', data: { options: { systemPrompt: '{{skills.x}}', skills: ['x'] } } }],
    };

    expect(findAgentSkillUsage(definition, 'x')).toEqual(['n1']);
  });

  it.each([null, undefined, {}, { nodes: 'x' }, { nodes: [null] }])('should return nothing for %j', (definition) => {
    expect(findAgentSkillUsage(definition, 'x')).toEqual([]);
  });
});
