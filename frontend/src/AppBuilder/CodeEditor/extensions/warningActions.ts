import { trackIgnoresReset, trackWarningIgnored, trackWarningsSwitched } from './analytics';
import type { FieldContext } from './fieldContext';
import type { CodeHinterDiagnostic } from './types';
import { warningPreferences } from './warningPreferences';

type PreferencesMeta = Pick<FieldContext, 'appId' | 'buildMode'>;

export function ignoreWarning(context: FieldContext, diagnostic: CodeHinterDiagnostic) {
  if (warningPreferences.ignore(context.appId, diagnostic)) trackWarningIgnored(context, diagnostic);
}

export function setBindingWarnings(context: PreferencesMeta, on: boolean) {
  if (warningPreferences.setWarningsOn(on)) trackWarningsSwitched(context, on);
}

export function resetBindingWarningIgnores(context: PreferencesMeta) {
  const count = warningPreferences.reset(context.appId);
  if (count) trackIgnoresReset(context, count);
}

export function isLiveWarningEntity(
  entity: NonNullable<CodeHinterDiagnostic['ignoreEntity']>,
  pages: { components?: Record<string, unknown> }[],
  queries: { id: string }[]
) {
  return entity.namespace === 'components'
    ? pages.some(({ components }) => Object.prototype.hasOwnProperty.call(components ?? {}, entity.id))
    : queries.some((query) => query.id === entity.id);
}

export function pruneBindingWarningIgnores(
  appId: string,
  pages: Parameters<typeof isLiveWarningEntity>[1],
  queries: Parameters<typeof isLiveWarningEntity>[2],
  versionId?: string
) {
  warningPreferences.prune(appId, (namespace, id) => isLiveWarningEntity({ namespace, id }, pages, queries), versionId);
}
