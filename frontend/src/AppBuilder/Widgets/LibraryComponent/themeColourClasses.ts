/*
  The theme's 15 colours as classes, named by the theme key: tj-color-<group>-<token> (text), tj-bg-… (background),
  tj-border-… (border colour), e.g. tj-bg-brand-secondary. Each reads the --cc-* variable the host sets from the app's
  theme, so it follows the theme and dark mode live. A code page's frame and a code component's shadow root carry them.
*/

// [theme key, the host variable it sets]
export const THEME_COLOUR_KEYS: [string, string][] = [
  ['brand.primary', '--cc-primary-brand'],
  ['brand.secondary', '--cc-secondary-brand'],
  ['brand.tertiary', '--cc-tertiary-brand'],
  ['text.primary', '--cc-primary-text'],
  ['text.placeholder', '--cc-placeholder-text'],
  ['text.onSolid', '--cc-onSolid-text'],
  ['surface.appBackground', '--cc-appBackground-surface'],
  ['surface.surface1', '--cc-surface1-surface'],
  ['surface.surface2', '--cc-surface2-surface'],
  ['surface.surface3', '--cc-surface3-surface'],
  ['border.default', '--cc-default-border'],
  ['border.weak', '--cc-weak-border'],
  ['systemStatus.success', '--cc-success-systemStatus'],
  ['systemStatus.error', '--cc-error-systemStatus'],
  ['systemStatus.warning', '--cc-warning-systemStatus'],
];

export type ThemeColourProperty = 'color' | 'bg' | 'border';

export const THEME_COLOUR_PROPERTIES: Record<ThemeColourProperty, string> = {
  color: 'color',
  bg: 'background-color',
  border: 'border-color',
};

/** tj-bg-brand-secondary for ('bg', 'brand.secondary'). */
export const themeColourClass = (property: ThemeColourProperty, key: string): string =>
  `tj-${property}-${key.replace('.', '-')}`;

/** The 45 rules: every theme colour as text, background and border colour. */
export const themeColourClassesCss = (): string =>
  (Object.keys(THEME_COLOUR_PROPERTIES) as ThemeColourProperty[])
    .flatMap((property) =>
      THEME_COLOUR_KEYS.map(
        ([key, variable]) =>
          `.${themeColourClass(property, key)} { ${THEME_COLOUR_PROPERTIES[property]}: var(${variable}); }`
      )
    )
    .join('\n');
