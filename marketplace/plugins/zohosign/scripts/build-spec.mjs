// Regenerates openapi-specs/zohosign.json from Zoho Sign's OpenAPI file.
//
//   curl -sL https://api.swaggerhub.com/apis/zohosign/zohosign_api/1.0.0 -o /tmp/zohosign.json
//   node plugins/zohosign/scripts/build-spec.mjs /tmp/zohosign.json      (from marketplace/)
//
// Zoho last changed that file in 2021, so this script adds the endpoints and inputs it lacks. They come from
// https://www.zoho.com/sign/api/ and were checked against the API, which rejects unknown keys.
//
// Zoho takes most inputs as JSON inside one "data" field. The query form only shows top-level body fields, so the
// fields inside "data" are lifted to the top level here, and lib/index.ts puts them back when sending.
import { readFileSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const OUT_FILE = join(dirname(fileURLToPath(import.meta.url)), '../openapi-specs/zohosign.json');

const string = (description) => ({ type: 'string', description });
const integer = (description) => ({ type: 'integer', description });
const boolean = (description) => ({ type: 'boolean', description });
const object = (description) => ({ type: 'object', description });
const array = (description) => ({ type: 'array', items: { type: 'object' }, description });

const file = string('A File Picker file object, a list of them, or a base64 string.');

const settings = {
  notes: string('Message sent to all recipients.'),
  expiration_days: integer('Number of days after which the document expires.'),
  is_sequential: boolean('true to collect signatures in signing_order, false to collect them in parallel.'),
  email_reminders: boolean('Send automatic reminders.'),
  reminder_period: integer('Days between reminders.'),
  folder_id: string('ID of the folder to file it in.'),
  request_type_id: string('ID of the document type.'),
  description: string('Description, visible to the sender.'),
};

const redirect_pages = object(
  'Pages to open after embedded signing. JSON with sign_success, sign_completed, sign_declined and sign_later URLs.'
);
const RECIPIENT_HELP =
  'Each has recipient_name, recipient_email, action_type (SIGN, VIEW, INPERSONSIGN or APPROVER), signing_order and verify_recipient.';
const FIELDS_HELP = 'Put signature fields in fields, for example { "image_fields": [...], "text_fields": [...] }.';

const without = (fields, ...names) =>
  Object.fromEntries(Object.entries(fields).filter(([name]) => !names.includes(name)));

// Body fields, keyed by operation. These replace the ones in Zoho's file.
const BODIES = {
  'POST /requests': {
    file,
    request_name: string('Required. Name of the document.'),
    actions: array(`Recipients, as JSON. ${RECIPIENT_HELP} Add "is_embedded": true to sign inside your app.`),
    ...settings,
    self_sign: boolean('true to sign the document yourself.'),
    redirect_pages,
  },
  'PUT /requests/{request_id}': {
    file,
    request_name: string('Name of the document.'),
    actions: array(`Recipients to change, as JSON. Include action_id for existing ones. ${FIELDS_HELP}`),
    deleted_actions: array('action_id values of recipients to remove, as a JSON list.'),
    ...settings,
    validity: integer('Validity of the document, in days.'),
    redirect_pages,
  },
  'POST /requests/{request_id}/submit': {
    actions: array(`Recipients with their fields, as JSON. Each needs action_id and action_type. ${FIELDS_HELP}`),
    request_name: string('Name of the document.'),
    ...without(settings, 'description'),
  },
  'PUT /requests/{request_id}/delete': {
    recall_inprogress: boolean('true to recall the document first if it is still being signed.'),
    reason: string('Reason for recalling the document.'),
  },
  'PUT /requests/{request_id}/extend': {
    expire_by: string('Required. New expiry date, for example 30 November 2027.'),
  },
  'POST /folders': { folder_name: string('Required. Name of the folder.') },
  'POST /requesttypes': {
    request_type_name: string('Required. Name of the document type.'),
    request_type_description: string('Description of the document type.'),
  },
  'PUT /requesttypes/{request_type_id}': {
    request_type_name: string('Required. Name of the document type.'),
    request_type_description: string('Description of the document type.'),
  },
  'POST /templates': {
    file,
    template_name: string('Required. Name of the template.'),
    actions: array('Recipient roles, as JSON. Each has role, action_type, signing_order and verify_recipient.'),
    ...settings,
  },
  'PUT /templates/{template_id}': {
    template_name: string('Name of the template.'),
    actions: array(`Recipient roles to change, as JSON. Include action_id for existing ones. ${FIELDS_HELP}`),
    document_fields: array('Fields the sender fills in, as JSON. Each entry has document_id and fields.'),
    ...settings,
  },
  'POST /templates/{template_id}/createdocument': {
    actions: array('Recipients for each role, as JSON. Each needs action_id, recipient_name and recipient_email.'),
    field_data: object(
      'Values for the prefilled fields, as JSON with field_text_data, field_boolean_data and field_date_data.'
    ),
    request_name: string('Name of the document. Defaults to the template name.'),
    notes: string('Message sent to all recipients.'),
    is_quicksend: boolean('true to send right away, false to keep it as a draft.'),
  },
  'POST /signgroups': {
    signing_group_name: string('Required. Name of the signer group.'),
    recipients: array('Required. At least two members, as JSON. Each has recipient_name and recipient_email.'),
  },
  'PUT /signgroups/{signing_group_id}': {
    signing_group_name: string('Required. Name of the signer group, even if it does not change.'),
    recipients: array('Members to add, as JSON. Each has recipient_name and recipient_email.'),
    delete_ids: array('recipient_id values of members to remove, as a JSON list.'),
  },
};

const query = (name, schema) => {
  const { description, ...rest } = schema;
  return { name, in: 'query', description, schema: rest };
};

const paging = (sortColumns, searchColumns) => [
  query('row_count', integer('Number of rows to return.')),
  query('start_index', integer('Position of the first row, starting at 1.')),
  query('sort_column', string(`Column to sort by: ${sortColumns}.`)),
  query('sort_order', string('ASC or DESC.')),
  query('search_columns', object(`Search filters as JSON. Columns: ${searchColumns}.`)),
];

const QUERIES = {
  'GET /requests': [
    query(
      'request_status',
      string('all, completed, scheduled, inprogress, correction, rejected, expired, recalled or draft.')
    ),
    ...paging(
      'request_name, folder_name, owner_full_name, recipient_email, form_name or created_time',
      'request_name, folder_name, owner_full_name, recipient_email, recipient_name, form_name, template_name'
    ),
  ],
  'GET /templates': paging('template_name, created_time or modified_time', 'template_name'),
  'GET /signgroups': paging('created_time, modified_time or signing_group_name', 'signing_group_name'),
  'GET /requests/{request_id}/pdf': [
    query('with_coc', boolean('true to include the completion certificate.')),
    query('merge', boolean('true to merge all files into one PDF.')),
    query('password', string('Password of the document, if it has one.')),
  ],
  'POST /requests/{request_id}/actions/{action_id}/embedtoken': [
    query(
      'host',
      string('Address of the page that shows the signing screen in an iframe, such as https://example.com.')
    ),
  ],
};

// Endpoints missing from Zoho's file: [operation, summary, description].
const ADDED = [
  [
    'POST /requests/{request_id}/markforcorrection',
    'Correct a sent document',
    'Reopens a sent document so it can be changed. Only works before any recipient has signed.',
  ],
  ['PUT /requests/{request_id}/extend', 'Extend a document', 'Moves the expiry date of a document.'],
  [
    'POST /requests/{request_id}/actions/{action_id}/embedtoken',
    'Get an embedded signing link',
    'Returns a one-time link to sign inside your app. It must be opened within two minutes, and the recipient must have is_embedded set.',
  ],
  [
    'POST /requests/{request_id}/embedsendtoken',
    'Get an embedded sending link for a document',
    'Returns a link to place fields on a draft and send it. It must be opened within two minutes.',
  ],
  [
    'POST /templates/{template_id}/embedsendtoken',
    'Get an embedded sending link for a template',
    'Returns a link to edit the fields of a template. It must be opened within two minutes.',
  ],
  ['GET /signgroups', 'List signer groups', 'Lists signer groups.'],
  ['POST /signgroups', 'Create a signer group', 'Creates a named group of recipients that documents can be sent to.'],
  ['PUT /signgroups/{signing_group_id}', 'Update a signer group', 'Renames a group, or adds and removes members.'],
  [
    'GET /signgroups/{signing_group_id}/recipients',
    'Get the members of a signer group',
    'Lists the members of a group.',
  ],
];

const PATH_PARAMETERS = {
  Request_Id: 'request_id',
  Document_Id: 'document_id',
  Template_Id: 'template_id',
  RequestTypeId: 'request_type_id',
};

const renamePath = (path) => path.replace(/{(\w+)}/g, (_match, name) => `{${PATH_PARAMETERS[name] ?? name}}`);

function buildOperation(key, summary, description, responses) {
  const names = [...key.matchAll(/{(\w+)}/g)].map((match) => match[1]);
  // IDs are strings: they are longer than a JavaScript number can hold exactly.
  const path = names.map((name) => ({ name, in: 'path', required: true, schema: { type: 'string' } }));
  const parameters = [...path, ...(QUERIES[key] ?? [])];
  const properties = BODIES[key];
  const type = properties?.file ? 'multipart/form-data' : 'application/x-www-form-urlencoded';
  return {
    summary,
    description,
    ...(parameters.length && { parameters }),
    ...(properties && { requestBody: { content: { [type]: { schema: { type: 'object', properties } } } } }),
    responses,
  };
}

function main() {
  const source = JSON.parse(readFileSync(process.argv[2], 'utf8'));
  const operations = new Map();

  for (const [path, methods] of Object.entries(source.paths)) {
    for (const [method, operation] of Object.entries(methods)) {
      const key = `${method.toUpperCase()} ${renamePath(path)}`;
      const isPdf = Boolean(operation.responses['200'].content?.['application/pdf']);
      const content = isPdf && { content: { 'application/pdf': { schema: { type: 'string', format: 'binary' } } } };
      const responses = { 200: { description: 'Success', ...content } };
      operations.set(
        key,
        buildOperation(key, operation.summary, operation.description ?? operation.summary, responses)
      );
    }
  }
  for (const [key, summary, description] of ADDED) {
    if (operations.has(key)) throw new Error(`${key} is now in Zoho's file; remove it from ADDED.`);
    operations.set(key, buildOperation(key, summary, description, { 200: { description: 'Success' } }));
  }
  for (const key of [...Object.keys(BODIES), ...Object.keys(QUERIES)]) {
    if (!operations.has(key)) throw new Error(`${key} is not in Zoho's file or in ADDED.`);
  }

  const paths = {};
  for (const [key, operation] of operations) {
    const [method, path] = key.split(' ');
    // The query form groups operations by the second path segment, so /v1 has to be part of the path.
    (paths[`/v1${path}`] ??= {})[method.toLowerCase()] = operation;
  }
  const spec = {
    openapi: '3.0.0',
    info: { title: source.info.title, version: source.info.version },
    servers: [{ url: 'https://sign.zoho.com/api' }],
    security: source.security,
    paths,
    components: { securitySchemes: source.components.securitySchemes },
  };
  writeFileSync(OUT_FILE, `${JSON.stringify(spec, null, 2)}\n`);
  console.log(`${operations.size} operations written to ${OUT_FILE}`);
}

main();
