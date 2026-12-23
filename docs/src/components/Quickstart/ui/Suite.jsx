import React from 'react';
import { Search } from 'lucide-react';
import Art from './art';

const PARTS = [
  ['button', 'Button'], ['table', 'Table'], ['form', 'Form'],
  ['chart', 'Chart'], ['listview', 'List View'], ['textInput', 'Text Input'],
  ['dropdown', 'Dropdown'], ['tabs', 'Tabs'], ['modal', 'Modal'],
  ['calendar', 'Calendar'], ['statistics', 'Statistics'], ['image', 'Image'],
];

/** ToolJet's components, beside the app built from them. A picture, not a control. */
export default function Suite() {
  return (
    <div className="suite" aria-hidden="true">
      <b>Components</b>
      <p><Search size={13} /> Search components</p>
      <div>{PARTS.map(([id, name]) => <span key={id}><i><Art name={id} size={24} /></i>{name}</span>)}</div>
    </div>
  );
}
