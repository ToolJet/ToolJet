/**
 * TH-12: a Form generated from a JSON schema builds its children from the registered widget definitions. Those carry the
 * new-drop theme defaults (borderRadiusStyle: 'large', boxShadowStyle: 'none'), and generated children are never saved
 * or loaded, so nothing stripped them: the schema's borderRadius lost to the theme's Large.
 */
import { generateUIComponents } from '@/AppBuilder/Widgets/Form/FormUtils';

const schema = {
  title: 'Old form',
  properties: { name: { type: 'textinput', label: 'Name', styles: { borderRadius: 20 } } },
  submitButton: { value: 'Submit', styles: { borderRadius: 20 } },
};

const byType = (components, type) => components.find((c) => c.component === type);

describe('Form generated from a JSON schema', () => {
  it('gives the generated input and submit button the schema radius, not the theme Large', () => {
    const components = generateUIComponents(schema, true, 'form1');
    [byType(components, 'TextInput'), byType(components, 'Button')].forEach((child) => {
      const { styles } = child.definition;
      expect(styles.borderRadius).toBe(20);
      expect(styles).not.toHaveProperty('borderRadiusStyle');
      expect(styles).not.toHaveProperty('boxShadowStyle');
    });
  });

  it('adds no theme style defaults to generated children that set no radius', () => {
    const components = generateUIComponents({ properties: { name: { type: 'textinput', label: 'Name' } } }, true, 'f');
    const { styles } = byType(components, 'TextInput').definition;
    expect(styles).not.toHaveProperty('borderRadiusStyle');
    expect(styles).not.toHaveProperty('boxShadowStyle');
  });
});
