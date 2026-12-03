/**
 * Importing an app must keep its Table button-column icons the colour they were when it was exported.
 *
 * A solid button used to draw its icon white whenever the saved icon colour was `var(--cc-default-icon)`, the value
 * every new button got. The button column now draws the saved colour as is, so a builder who picks that grey swatch
 * gets grey. BackfillTableButtonIconColor rewrites the old default to `#FFFFFF` on existing solid buttons; an export
 * from before TABLE_BUTTON_ICON_COLOR_FIRST_VERSION never had that migration run, so the import does the same.
 */

import { Component } from '@entities/component.entity';
import { migrateProperties } from '@modules/apps/services/app-import-export.service';

type Button = { id: string; buttonType?: string; buttonIconColor?: string };

const columnsWith = (buttons: Button[]) => ({
  columns: {
    value: [
      { id: 'col-name', name: 'name', columnType: 'string' },
      { id: 'col-actions', name: 'actions', columnType: 'button', buttons },
    ],
  },
});

/** The imported Table's buttons; the import adds other keys too, which other specs cover. */
const importedButtons = (buttons: Button[], tooljetVersion: string): Button[] =>
  migrateProperties('Table', { properties: columnsWith(buttons) } as unknown as Component, [], tooljetVersion)
    .properties.columns.value[1].buttons;

describe('app import: Table button-column icon colour', () => {
  describe('an export from before 4.0.10-lts', () => {
    it('should give a solid button with the old default icon colour a white icon, as it rendered', () => {
      expect(
        importedButtons(
          [
            { id: 'solid', buttonType: 'solid', buttonIconColor: 'var(--cc-default-icon)' },
            { id: 'untyped', buttonIconColor: 'var(--cc-default-icon)' },
          ],
          '4.0.9-lts'
        )
      ).toEqual([
        { id: 'solid', buttonType: 'solid', buttonIconColor: '#FFFFFF' },
        { id: 'untyped', buttonIconColor: '#FFFFFF' },
      ]);
    });

    it('should leave outline buttons and other icon colours alone', () => {
      const buttons = [
        { id: 'outline', buttonType: 'outline', buttonIconColor: 'var(--cc-default-icon)' },
        { id: 'custom', buttonType: 'solid', buttonIconColor: '#FF0000' },
      ];
      expect(importedButtons(buttons, '3.21.99-lts')).toEqual(buttons);
    });
  });

  describe('an export from 4.0.10-lts on', () => {
    it('should keep a grey icon a builder picked on purpose', () => {
      const buttons = [{ id: 'solid', buttonType: 'solid', buttonIconColor: 'var(--cc-default-icon)' }];
      expect(importedButtons(buttons, '4.0.10-lts')).toEqual(buttons);
    });
  });
});
