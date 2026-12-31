// Regenerates openapi-specs/ from DocuSign's Swagger 2 file (esignature.rest.swagger-v2.1.json).
//
// Run from marketplace/ after `npm install` there:
//   node plugins/docusign/scripts/build-specs.mjs <swagger.json>
//
// The query editor expands the selected operation and saves it with the query, so circular and deeply
// nested schemas have to go. Only what the form reads is kept: parameters and top-level body fields.
import { execFileSync } from 'child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = join(HERE, '../openapi-specs');
const SPLIT_SCRIPT = join(HERE, '../../../../.agents/skills/create-plugin/scripts/split-spec.mjs');
const CONVERTER = 'swagger2openapi@7.0.8';

const FILE_HELP = 'File to upload: a File Picker file object, or a base64 string.';
const RAW_BODY_HELP = ' For the body, use a File Picker file object or a base64 string.';
// Declared as multipart by DocuSign; sent as JSON.
const CHUNKED_UPLOADS = '/v2.1/accounts/{accountId}/chunked_uploads';

// One file per entity in lib/operations.json, listing the spec tags it takes. "*" takes the rest.
const GROUPS = {
  envelopes:
    'Envelopes,EnvelopeAttachments,Comments,EnvelopeCustomFields,EnvelopeEmailSettings,EnvelopeFormData,EnvelopeLocks,EnvelopePublish,EnvelopeShares,EnvelopeTemplates,EnvelopeTransferRules,EnvelopeViews,EnvelopeHtmlDefinitions,ResponsiveHtmlPreview,EnvelopeConsumerDisclosures,ChunkedUploads',
  'envelope-documents':
    'EnvelopeDocuments,EnvelopeDocumentFields,EnvelopeDocumentHtmlDefinitions,EnvelopeDocumentTabs,DocumentResponsiveHtmlPreview,DocumentGeneration,TabsBlob',
  'envelope-recipients': 'EnvelopeRecipients,EnvelopeRecipientTabs,EnvelopeDocumentVisibility,IdentityVerifications',
  'envelope-workflows': 'EnvelopeWorkflowDefinition',
  templates:
    'Templates,TemplateCustomFields,TemplateDocuments,TemplateDocumentFields,TemplateDocumentHtmlDefinitions,TemplateDocumentTabs,TemplateDocumentResponsiveHtmlPreview,TemplateHtmlDefinitions,TemplateLocks,TemplateRecipients,TemplateDocumentVisibility,TemplateRecipientTabs,TemplateResponsiveHtmlPreview,TemplateViews,FavoriteTemplates,CustomTabs',
  'bulk-send': 'BulkSend',
  powerforms: 'PowerForms,PowerFormData',
  'folders-and-workspaces': 'Folders,Workspaces,WorkspaceItems,CloudStorage,CloudStorageProviders',
  'users-and-groups':
    'Users,UserCustomSettings,UserProfiles,UserSignatures,Authorizations,Contacts,Groups,GroupBrands,GroupUsers,SigningGroups,SigningGroupUsers',
  connect: 'ConnectConfigurations,ConnectEvents',
  billing: 'BillingPlans,Invoices,Payments,PaymentGatewayAccounts',
  notary: 'Notary,NotaryJournals,NotaryJurisdiction',
  account: '*',
};

const mapValues = (object, fn) => Object.fromEntries(Object.entries(object).map(([k, v]) => [k, fn(v, k)]));

const dropExtensions = (object) => {
  for (const key of Object.keys(object)) if (key.startsWith('x-')) delete object[key];
};

// The form shows descriptions as plain text, so markdown, HTML and tables are removed.
function plainText(description, max = 300) {
  if (!description) return description;
  const text = description
    .replace(/```[\s\S]*?```/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\[[^\]]*\]/g, '$1')
    .replace(/[`*]/g, '')
    .replace(/\{\{|\}\}/g, '')
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph && !/^[#|]/.test(paragraph))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const sentenceEnd = cut.lastIndexOf('. ');
  return sentenceEnd > 60 ? cut.slice(0, sentenceEnd + 1) : `${cut.slice(0, cut.lastIndexOf(' '))}...`;
}

function trim(spec) {
  const deref = (node) => {
    while (node?.$ref) {
      node = node.$ref
        .slice(2)
        .split('/')
        .reduce((at, key) => at[key.replace(/~1/g, '/').replace(/~0/g, '~')], spec);
    }
    return node;
  };

  const allProperties = (schema) => {
    const resolved = deref(schema);
    if (!resolved) return {};
    return Object.assign({ ...resolved.properties }, ...(resolved.allOf ?? []).map(allProperties));
  };

  const trimField = (field) => {
    const resolved = deref(field);
    const type = resolved.type || (resolved.properties || resolved.allOf ? 'object' : 'string');
    const description = plainText(field.description || resolved.description);
    return {
      type,
      ...(description && { description }),
      ...(resolved.enum && { enum: resolved.enum }),
      ...(type === 'array' && { items: { type: deref(resolved.items)?.type || 'object' } }),
    };
  };

  const trimBody = (operation, path) => {
    const body = deref(operation.requestBody);
    const content = {};
    for (const [contentType, media] of Object.entries(body.content)) {
      const source = deref(media.schema);
      const schema = { type: source.type || 'object' };
      if (source.format) {
        schema.format = source.format;
        schema.description = FILE_HELP;
        operation.description += RAW_BODY_HELP;
      }
      const properties = mapValues(allProperties(source), trimField);
      if (Object.keys(properties).length) schema.properties = properties;
      if (properties['file.xml']) properties['file.xml'].description = FILE_HELP;
      content[path === CHUNKED_UPLOADS ? 'application/json' : contentType] = { schema };
    }
    return { ...(body.description && { description: body.description }), content };
  };

  // Response schemas are dropped. File content types stay: the plugin sends them as the Accept header.
  const trimResponse = (response) => {
    const { description, content = {} } = deref(response);
    const isFile = Object.keys(content).some((type) => !/json|\*\/\*/.test(type));
    return {
      description: plainText(description) || '',
      ...(isFile && { content: mapValues(content, () => ({ schema: { type: 'string', format: 'binary' } })) }),
    };
  };

  // accountId comes from the connection. Path parameters keep longer help because it lists special values.
  const trimParameters = (holder) => {
    if (!holder.parameters) return;
    holder.parameters = holder.parameters
      .map(deref)
      .filter(({ name }) => name !== 'accountId')
      .map(({ name, in: location, required, description, schema }) => ({
        name,
        in: location,
        ...(required && { required: true }),
        ...(description && { description: plainText(description, location === 'path' ? 900 : 300) }),
        schema: { type: schema.type, ...(schema.enum && { enum: schema.enum }) },
      }));
    if (!holder.parameters.length) delete holder.parameters;
  };

  for (const [path, item] of Object.entries(spec.paths)) {
    trimParameters(item);
    for (const [method, operation] of Object.entries(item)) {
      if (method === 'parameters') continue;
      dropExtensions(operation);
      operation.description = plainText(operation.description, 500) || operation.summary || '';
      if (operation.summary) operation.summary = plainText(operation.summary, 200);
      if (operation.requestBody) operation.requestBody = trimBody(operation, path);
      operation.responses = mapValues(operation.responses, trimResponse);
      trimParameters(operation);
    }
  }

  for (const key of ['parameters', 'schemas', 'responses', 'requestBodies']) delete spec.components[key];
  dropExtensions(spec);
  delete spec.externalDocs;
  spec.info = { title: 'DocuSign eSignature REST API', version: spec.info.version };
  spec.tags = (spec.tags ?? []).map(({ name }) => ({ name }));
  return spec;
}

const [source] = process.argv.slice(2);
if (!source) {
  console.error('usage: node plugins/docusign/scripts/build-specs.mjs <swagger.json>');
  process.exit(1);
}

const workDir = mkdtempSync(join(tmpdir(), 'docusign-specs-'));
try {
  const converted = join(workDir, 'openapi3.json');
  const trimmed = join(workDir, 'trimmed.json');
  execFileSync('npx', ['-y', CONVERTER, resolve(source), '-o', converted], { stdio: ['ignore', 'ignore', 'inherit'] });
  writeFileSync(trimmed, JSON.stringify(trim(JSON.parse(readFileSync(converted, 'utf8')))));
  const groups = Object.entries(GROUPS).map(([name, tags]) => `${name}=${tags}`);
  execFileSync('node', [SPLIT_SCRIPT, trimmed, OUT_DIR, ...groups], { stdio: 'inherit' });
} finally {
  rmSync(workDir, { recursive: true, force: true });
}
