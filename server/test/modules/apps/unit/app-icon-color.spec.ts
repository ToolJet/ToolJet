/// <reference types="jest" />
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { AppCreateDto, AppUpdateDto } from '@modules/apps/dto';
import { APP_ICON_COLORS, APP_ICONS } from '@modules/apps/constants';
import { nextIcon, nextIconColor, normalizeAppIcon, sanitizeIconColor } from '@modules/apps/icon-defaults';

/** @group platform */
describe('App icon colour', () => {
  const colorError = async (Dto: typeof AppCreateDto | typeof AppUpdateDto, body: object) =>
    (await validate(plainToInstance(Dto as any, body) as object)).find((e) => e.property === 'icon_color');

  describe('DTO validation', () => {
    it.each(APP_ICON_COLORS)('should accept the palette name %s on create and update', async (color) => {
      expect(await colorError(AppCreateDto, { name: 'a', type: 'front-end', icon_color: color })).toBeUndefined();
      expect(await colorError(AppUpdateDto, { name: 'a', icon_color: color })).toBeUndefined();
    });

    it('should treat icon_color as optional', async () => {
      expect(await colorError(AppCreateDto, { name: 'a', type: 'front-end' })).toBeUndefined();
      expect(await colorError(AppUpdateDto, { name: 'a' })).toBeUndefined();
    });

    it.each(['#C1A1FC', 'magenta', 'PURPLE', ''])('should reject %p', async (value) => {
      expect(
        (await colorError(AppCreateDto, { name: 'a', type: 'front-end', icon_color: value }))?.constraints
      ).toHaveProperty('isIn');
      expect((await colorError(AppUpdateDto, { name: 'a', icon_color: value }))?.constraints).toHaveProperty('isIn');
    });
  });

  describe('nextIconColor', () => {
    it('should walk the palette in order', () => {
      APP_ICON_COLORS.forEach((color, index) => expect(nextIconColor(index)).toBe(color));
    });

    it('should wrap around after the last colour', () => {
      expect(nextIconColor(APP_ICON_COLORS.length)).toBe(APP_ICON_COLORS[0]);
      expect(nextIconColor(APP_ICON_COLORS.length + 2)).toBe(APP_ICON_COLORS[2]);
    });
  });

  describe('nextIcon', () => {
    it('should walk the icon list in order and wrap', () => {
      APP_ICONS.forEach((icon, index) => expect(nextIcon(index)).toBe(icon));
      expect(nextIcon(APP_ICONS.length)).toBe(APP_ICONS[0]);
    });
  });

  describe('sanitizeIconColor', () => {
    it('should keep a palette name and drop anything else', () => {
      expect(sanitizeIconColor('blue')).toBe('blue');
      for (const bad of ['#86B9FB', 'Blue', '', null, undefined, 3, {}]) expect(sanitizeIconColor(bad)).toBeNull();
    });
  });

  describe('normalizeAppIcon', () => {
    it('should convert each legacy name to its lucide name', () => {
      const legacy: Record<string, string> = {
        apps: 'blocks',
        archive: 'briefcase-business',
        floppydisk: 'file-text',
        folderupload: 'folder-up',
        grid: 'grid-2x2',
        home: 'store',
        sentfast: 'send',
        server: 'rows-3',
        share: 'share-2',
        shield: 'shield-check',
        table: 'table-2',
        menuhome: 'house',
        draghandle: 'grip-vertical',
      };
      for (const [from, to] of Object.entries(legacy)) expect(normalizeAppIcon(from)).toBe(to);
    });

    it('should leave lucide names, unknown names and empty values unchanged', () => {
      for (const same of ['blocks', 'layers', 'globe', 'sun', 'constructor', '', null, undefined])
        expect(normalizeAppIcon(same)).toBe(same);
    });

    it('should map every stored legacy name onto the icon list', () => {
      for (const to of [
        'blocks',
        'briefcase-business',
        'file-text',
        'folder-up',
        'grid-2x2',
        'store',
        'send',
        'rows-3',
        'share-2',
        'shield-check',
        'table-2',
        'house',
        'grip-vertical',
      ])
        expect(APP_ICONS).toContain(to);
    });
  });
});
