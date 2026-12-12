import { componentTypes } from '@/AppBuilder/WidgetManager/componentTypes';
import {
  mergeStaticAndDynamicActions,
  resolveLibraryComponentActions,
  resolveManifestActions,
  type ComponentDefinitionLike,
  type Pin,
} from '@/AppBuilder/Widgets/libraryComponentRevision';
import type { LibraryManifest } from '@/AppBuilder/types/libraryComponent.types';

export type ActionParam = {
  handle: string;
  type?: string;
  jsType?: 'string' | 'number' | 'boolean' | 'object' | 'array' | 'any';
  optional?: boolean;
  argName?: string;
  options?: unknown;
};

export type ComponentAction = { handle: string; displayName: string; params?: ActionParam[] };
type Definition = { component?: NonNullable<ComponentDefinitionLike['component']> & { component?: string } };
type Manifests = {
  libraryManifests: Record<string, LibraryManifest>;
  libraryPins?: Record<string, Pin>;
  packManifests: Record<string, LibraryManifest>;
};

export function resolveComponentActions(componentDef: Definition | undefined, manifests: Manifests): ComponentAction[] {
  const component = componentDef?.component;
  if (!component || !componentDef) return [];
  const staticActions = componentTypes.find((candidate) => candidate.component === component.component)?.actions ?? [];
  if (component.component === 'LibraryComponent') {
    const dynamicActions = resolveLibraryComponentActions(
      componentDef,
      manifests.libraryManifests,
      manifests.libraryPins
    );
    return mergeStaticAndDynamicActions(staticActions, dynamicActions);
  }
  if (component.component === 'PackComponent') {
    const { pack, componentName } = component.definition?.properties ?? {};
    const dynamicActions = resolveManifestActions(manifests.packManifests[pack?.value ?? ''], componentName?.value);
    return mergeStaticAndDynamicActions(staticActions, dynamicActions);
  }
  return staticActions;
}
