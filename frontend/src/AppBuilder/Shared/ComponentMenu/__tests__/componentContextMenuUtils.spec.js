import { resolveComponentMenuElement } from '../componentContextMenuUtils';

const widget = (id, editable = true) => {
  const element = document.createElement('div');
  if (editable) element.classList.add('moveable-box');
  element.setAttribute('widgetid', id);
  return element;
};

// Break this catches: parent wins over the clicked nested child, so Delete targets the wrong component.
test('CONTEXT-01 targets the deepest editable component and refuses mirror rows', () => {
  const parent = widget('parent');
  const child = widget('child');
  const leaf = document.createElement('span');
  parent.append(child);
  child.append(leaf);
  expect(resolveComponentMenuElement(leaf)).toBe(child);
  child.classList.remove('moveable-box');
  expect(resolveComponentMenuElement(leaf)).toBeNull();
  parent.setAttribute('component-type', 'ModuleViewer');
  expect(resolveComponentMenuElement(leaf)).toBe(parent);
});

// Break this catches: interception swallows native text/code editing or browser menus.
test('CONTEXT-02 leaves text inputs, editors, iframes and blank canvas alone', () => {
  const parent = widget('parent');
  expect(resolveComponentMenuElement(parent)).toBe(parent);
  for (const tag of ['input', 'textarea', 'iframe']) {
    const input = document.createElement(tag);
    parent.append(input);
    expect(resolveComponentMenuElement(input)).toBeNull();
  }
  const editor = document.createElement('div');
  editor.setAttribute('contenteditable', 'true');
  parent.append(editor);
  expect(resolveComponentMenuElement(editor)).toBeNull();
  expect(resolveComponentMenuElement(document.createElement('div'))).toBeNull();
});

// Existing editor wrappers have no context-menu-specific eligibility marker.
test('CONTEXT-12 resolves editable children and module instances using existing selection wrappers', () => {
  const parent = widget('container');
  const child = widget('nested-button');
  const leaf = document.createElement('span');
  parent.append(child);
  child.append(leaf);
  expect(resolveComponentMenuElement(leaf)).toBe(child);
  const module = widget('module-instance');
  module.setAttribute('component-type', 'ModuleViewer');
  const internal = widget('module-button', false);
  module.append(internal);
  internal.append(leaf);
  expect(resolveComponentMenuElement(leaf)).toBe(module);
  const input = document.createElement('input');
  internal.append(input);
  expect(resolveComponentMenuElement(input)).toBeNull();
});
