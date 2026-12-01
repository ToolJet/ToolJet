/// <reference types="jest" />
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { CreateAgentSkillDto, UpdateAgentSkillDto } from '@modules/workflows/dto/agent-skills.dto';

/** @group workflows */

const errorsFor = (cls: new () => object, body: Record<string, unknown>) =>
  validateSync(plainToInstance(cls, body)).map((error) => error.property);

const valid = { name: 'invoice_rules', description: 'How to read invoices', instructions: 'Read the total.' };

describe('CreateAgentSkillDto', () => {
  it('should accept a valid skill', () => {
    expect(errorsFor(CreateAgentSkillDto, valid)).toEqual([]);
  });

  it.each([
    ['name', ''],
    ['name', '1abc'],
    ['name', 'has-dash'],
    ['name', 'has space'],
    ['name', 'a'.repeat(65)],
    ['description', ''],
    ['description', '   '],
    ['description', 'x'.repeat(301)],
    ['instructions', ''],
    ['instructions', 'x'.repeat(50_001)],
  ])('should reject %s = %j', (field, value) => {
    expect(errorsFor(CreateAgentSkillDto, { ...valid, [field]: value })).toEqual([field]);
  });

  it('should accept the limits exactly', () => {
    expect(
      errorsFor(CreateAgentSkillDto, {
        name: 'a'.repeat(64),
        description: 'x'.repeat(300),
        instructions: 'x'.repeat(50_000),
      })
    ).toEqual([]);
  });
});

describe('UpdateAgentSkillDto', () => {
  it('should accept a partial update', () => {
    expect(errorsFor(UpdateAgentSkillDto, { description: 'New' })).toEqual([]);
  });

  it('should apply the same rules to the fields it gets', () => {
    expect(errorsFor(UpdateAgentSkillDto, { name: 'bad-name' })).toEqual(['name']);
  });
});
