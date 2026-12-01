type AgentNodeShape = { id?: unknown; type?: unknown; data?: { label?: unknown; options?: unknown } };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Labels of the Agent nodes in a workflow definition that paste the skill into a prompt or list it to load. */
export function findAgentSkillUsage(definition: unknown, name: string): string[] {
  const nodes: unknown[] = isRecord(definition) && Array.isArray(definition.nodes) ? definition.nodes : [];
  // Skill names are letters, digits and underscores, so they need no escaping; `\b` keeps `x` from matching `x_v2`.
  const reference = new RegExp(`\\bskills\\.${name}\\b`);
  const labels: string[] = [];
  for (const node of nodes) {
    if (!isRecord(node) || node.type !== 'agent') continue;
    const data = (isRecord(node.data) ? node.data : {}) as AgentNodeShape['data'];
    const options = isRecord(data.options) ? data.options : {};
    const documents = Array.isArray(options.documents) ? options.documents : [];
    const pasted = [options.systemPrompt, options.userPrompt, ...documents].some(
      (text) => typeof text === 'string' && reference.test(text)
    );
    const listed = Array.isArray(options.skills) && options.skills.includes(name);
    if (!pasted && !listed) continue;
    const label = typeof data.label === 'string' && data.label ? data.label : String(node.id);
    if (!labels.includes(label)) labels.push(label);
  }
  return labels;
}
