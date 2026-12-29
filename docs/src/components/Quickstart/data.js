// The one app, workspace and dataset that the whole Quickstart uses.
// Everything here is fictional. Change it once and every demo follows.

export const APP = 'Support Desk';
export const APP_SLUG = 'support-desk';
export const HOST = 'https://tooljet.example.com';
export const EDITOR_URL = `${HOST}/northwind/apps/${APP_SLUG}`;
export const ME = 'Maya Chen';

// What each builder is asked: React Builder through a coding agent, Visual Builder through ToolJet AI.
export const PROMPT = {
  react: 'Build a Support Desk app in ToolJet with React Builder. Keep the tickets in ToolJet Database and chart the volume.',
  visual: 'Build a support desk app. Show the ticket queue beside each conversation, and let the team search, filter and reply.',
};

// The tools the ToolJet MCP server calls to build the React app.
export const CALLS = [
  ['create_tables', 'Created the tickets table'],
  ['create_app', 'Created Support Desk'],
  ['code_app_data', 'Added the listTickets query'],
  ['code_app_write_files', 'Wrote the tickets screen'],
  ['code_app_build', 'Built the app'],
  ['code_app_install', 'Opened it in ToolJet'],
];

export const STATUSES = {
  Open: '#4368e3',
  'In progress': '#7c5ce0',
  Waiting: '#d97706',
  Resolved: '#12a594',
};

export const TICKETS = [
  { id: 1, customer: 'Harbor Foods', contact: 'Priya Nair', issue: 'Invoice shows last month’s total', created: '12 min ago', status: 'Open', priority: 'High', owner: 'Maya Chen', message: 'Our December invoice still has November’s total on it. Finance needs the right one today to close the month.', file: 'invoice-december.pdf', replies: ['Hi Priya, thanks for flagging this. The total was carried over from November. A corrected invoice is on its way.'] },
  { id: 2, customer: 'Alder Clinic', contact: 'Tom Weller', issue: 'Cannot add a second location', created: '40 min ago', status: 'Waiting', priority: 'Medium', owner: 'Theo Park', message: 'We open a second clinic on Monday, but the Add location button is greyed out for me.', replies: ['Hi Tom, your plan includes a second location. Billing is enabling it now.'] },
  { id: 3, customer: 'Brightline Travel', contact: 'Sofia Lind', issue: 'Booking export is missing two columns', created: '1 h ago', status: 'In progress', priority: 'High', owner: 'Maya Chen', message: 'Since yesterday the export has no fare class or agent columns. Our reports depend on both.', replies: ['Thanks, Sofia. We reproduced this and are restoring both columns.'] },
  { id: 4, customer: 'Fieldstone', contact: 'Sam Ortiz', issue: 'New teammate did not get an invite', created: '3 h ago', status: 'Open', priority: 'Low', owner: null, message: 'I invited a colleague this morning and nothing has arrived, not even in spam.' },
  { id: 5, customer: 'Juniper Studio', contact: 'Lea Hoffmann', issue: 'Change the billing contact', created: '5 h ago', status: 'Resolved', priority: 'Low', owner: 'Theo Park', message: 'Please send invoices to our new office manager from January.', replies: ['Done. Invoices go to your new office manager from January.'] },
  { id: 6, customer: 'Kestrel Freight', contact: 'Dan Moss', issue: 'Tracking page loads slowly', created: 'Yesterday', status: 'In progress', priority: 'High', owner: 'Ana Ruiz', message: 'The tracking page takes about ten seconds to load for every shipment.', replies: ['Thanks for the report, Dan. We are looking into the slow requests.'] },
  { id: 7, customer: 'Lumen Dental', contact: 'Ivy Cole', issue: 'Reminder emails arrive twice', created: 'Yesterday', status: 'Waiting', priority: 'Medium', owner: 'Ana Ruiz', message: 'Patients are getting each appointment reminder twice, a minute apart.', replies: ['Hi Ivy, could you send us one of the duplicate emails?'] },
  { id: 8, customer: 'Orchard Labs', contact: 'Ben Aoki', issue: 'Add single sign-on for the team', created: 'Yesterday', status: 'Open', priority: 'Medium', owner: null, message: 'We would like the whole team to sign in through our identity provider. What do you need from us?' },
];

// Tickets per day, oldest first.
export const VOLUME = [
  ['4 Dec', 9, 7], ['5 Dec', 12, 10], ['6 Dec', 11, 12], ['7 Dec', 14, 11], ['8 Dec', 8, 10], ['9 Dec', 3, 4], ['10 Dec', 2, 3],
  ['11 Dec', 13, 9], ['12 Dec', 15, 14], ['13 Dec', 12, 13], ['14 Dec', 16, 15], ['15 Dec', 11, 14], ['16 Dec', 5, 6], ['17 Dec', 6, 4],
];
