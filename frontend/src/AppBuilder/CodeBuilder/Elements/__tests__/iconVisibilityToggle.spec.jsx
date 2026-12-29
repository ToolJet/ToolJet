/**
 * The Inspector's icon field (Icon.jsx) and its show/hide eye, driven by the field meta the Inspector really
 * passes: each built-in widget's registered icon field, and a pack component's icon prop built by fieldMeta().
 *
 * Regression: b1d518fcc3 (PR #18847) hid the eye whenever the meta said `visibility: false`, meant for pack
 * icon fields. Most built-in widgets' icon fields already carried that key, unused, so 18 of them lost the eye:
 * an icon hidden by default could not be shown, one shown by default could not be hidden.
 */
import React from 'react';
import { render } from '@testing-library/react';
import { Icon } from '@/AppBuilder/CodeBuilder/Elements/Icon';
import { componentTypeDefinitionMap } from '@/AppBuilder/WidgetManager/componentTypes';
import { fieldMeta } from '@/AppBuilder/RightSideBar/Inspector/Components/LibraryComponent/utils';

const eye = () => document.querySelector('[data-cy="icon-visibility-button"]');

// Every icon field a built-in widget registers, in any section.
const builtInIconFields = Object.entries(componentTypeDefinitionMap).flatMap(([type, def]) =>
  ['properties', 'styles', 'general', 'generalStyles'].flatMap((section) =>
    Object.entries(def?.[section] ?? {})
      .filter(([, meta]) => meta?.type === 'icon')
      .map(([key, meta]) => [`${type}.${section}.${key}`, meta])
  )
);

describe('the icon field show/hide eye', () => {
  test('[IconField-EYE-003] covers the built-in widgets named in the report', () => {
    const types = new Set(builtInIconFields.map(([name]) => name.split('.')[0]));
    ['TextInput', 'PasswordInput', 'EmailInput', 'FileInput', 'FileButton', 'Button'].forEach((type) =>
      expect(types).toContain(type)
    );
  });

  test.each(builtInIconFields)('[IconField-EYE-001] is offered on the built-in field %s', (_name, meta) => {
    render(<Icon value="IconHome2" onChange={jest.fn()} meta={meta} iconVisibility={false} />);
    expect(eye()).toBeInTheDocument();
  });

  test('[IconField-EYE-002] is not offered on a pack component icon prop', () => {
    const meta = fieldMeta({ name: 'icon', type: 'string', inspector: 'icon' });
    expect(meta.type).toBe('icon');

    render(<Icon value="IconBell" onChange={jest.fn()} meta={meta} />);

    expect(eye()).toBeNull();
  });
});
