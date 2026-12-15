import { APP_ICON_COLORS, APP_ICONS, AppIconColor } from './constants';

// New apps walk the palette in order; `createdCount` is how many apps the workspace already has.
export const nextIconColor = (createdCount: number): AppIconColor =>
  APP_ICON_COLORS[createdCount % APP_ICON_COLORS.length];

export const nextIcon = (createdCount: number): string => APP_ICONS[createdCount % APP_ICONS.length];

// Imported and pulled files are untrusted: anything outside the palette is dropped, not stored.
export const sanitizeIconColor = (value: unknown): AppIconColor | null =>
  (APP_ICON_COLORS as readonly unknown[]).includes(value) ? (value as AppIconColor) : null;

// Files exported before the lucide names (git repos, app.json imports) carry the 16 legacy names.
const LEGACY_ICON_NAMES: Readonly<Record<string, string>> = {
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

// Legacy name -> lucide name; any other value (already lucide, custom, empty) passes through unchanged.
export const normalizeAppIcon = <T extends string | null | undefined>(icon: T): T =>
  (typeof icon === 'string' && Object.prototype.hasOwnProperty.call(LEGACY_ICON_NAMES, icon)
    ? LEGACY_ICON_NAMES[icon]
    : icon) as T;
