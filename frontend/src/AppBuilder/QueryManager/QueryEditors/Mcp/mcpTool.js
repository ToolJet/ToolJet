// Must encode byte for byte like plugins/packages/mcp/lib/saved-tool.ts. base64 keeps {{ }} resolution off server text.

const CHUNK = 0x8000;

const toBase64 = (text) => {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK) binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  return btoa(binary);
};

const fromBase64 = (value) => new TextDecoder().decode(Uint8Array.from(atob(value), (char) => char.charCodeAt(0)));

export const encodeSavedTool = ({ name, title, description, inputSchema, savedAt }) =>
  toBase64(
    JSON.stringify({
      name,
      ...(title ? { title } : {}),
      ...(description !== undefined ? { description } : {}),
      inputSchema,
      savedAt,
    })
  );

export const decodeSavedTool = (value) => {
  if (typeof value !== 'string' || value === '' || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return null;
  try {
    const tool = JSON.parse(fromBase64(value));
    const isTool =
      tool &&
      typeof tool.name === 'string' &&
      tool.inputSchema !== null &&
      typeof tool.inputSchema === 'object' &&
      !Array.isArray(tool.inputSchema);
    if (!isTool) return null;
    const { title, description, ...rest } = tool;
    return {
      ...rest,
      ...(typeof title === 'string' ? { title } : {}),
      ...(typeof description === 'string' ? { description } : {}),
    };
  } catch {
    return null;
  }
};

const stable = (value) => {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stable(value[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value ?? null);
};

const comparable = (tool) =>
  stable({ title: tool.title ?? null, description: tool.description ?? '', inputSchema: tool.inputSchema ?? {} });

export const compareTools = (saved, listedTools) => {
  const listed = (listedTools ?? []).find((tool) => tool.name === saved.name);
  if (!listed) return { status: 'removed' };
  return comparable(listed) === comparable(saved) ? { status: 'unchanged' } : { status: 'updated', tool: listed };
};

const typesOf = (property) => {
  if (property?.type === undefined) return [];
  return Array.isArray(property.type) ? property.type : [property.type];
};

const kindOf = (property) => {
  if (Array.isArray(property?.enum)) return 'enum';
  const types = typesOf(property);
  if (types.length === 0 || types.includes('string')) return 'string';
  if (types.includes('number') || types.includes('integer')) return 'number';
  if (types.includes('boolean')) return 'boolean';
  return 'json';
};

const placeholderFor = (kind, property) => {
  if (kind === 'enum') return String(property.enum[0] ?? '');
  if (kind === 'number') return 'Number';
  if (kind === 'boolean') return 'true or false';
  if (kind === 'json') return typesOf(property).includes('array') ? '[ ]' : '{ }';
  return '';
};

export const argumentFields = (inputSchema) => {
  const properties = inputSchema?.properties ?? {};
  const required = new Set(Array.isArray(inputSchema?.required) ? inputSchema.required : []);
  return Object.entries(properties).map(([name, property]) => {
    const kind = kindOf(property);
    const helpText = [
      property?.description ?? '',
      kind === 'enum' ? `One of: ${property.enum.map(String).join(', ')}` : '',
    ]
      .filter(Boolean)
      .join('. ');
    return { name, required: required.has(name), kind, placeholder: placeholderFor(kind, property), helpText };
  });
};

const hasValue = (value) => value !== undefined && value !== null && value !== '';

export const reconcileArguments = (args, inputSchema) => {
  const properties = inputSchema?.properties ?? {};
  const kept = {};
  const removed = [];
  for (const [name, value] of Object.entries(args ?? {})) {
    if (Object.prototype.hasOwnProperty.call(properties, name)) kept[name] = value;
    else if (hasValue(value)) removed.push(name);
  }
  return { arguments: kept, removed };
};

export const argumentText = (value) => {
  if (value === undefined || value === null) return '';
  return typeof value === 'string' ? value : JSON.stringify(value);
};
