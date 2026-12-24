import { APP_ACTION_SIGNATURES } from '../appActionSignatures';
import { closestName } from './didYouMean';
import type { CodeHinterDiagnostic, Reference } from '../types';

function choiceList(values: string[]): string {
  if (values.length < 2) return values.join('');
  return values.slice(0, -1).join(', ') + ' or ' + values[values.length - 1];
}

export function invalidArgumentChoices(references: Reference[]): CodeHinterDiagnostic[] {
  return references.flatMap((ref) => {
    if (ref.namespace !== 'actions' || ref.segments.length !== 1 || !ref.call || ref.computed) return [];
    const action = String(ref.segments[0].name);
    const signature = APP_ACTION_SIGNATURES[action];
    if (!signature?.choicesVerified) return [];
    const spreadIndex = ref.call.args.findIndex((arg) => arg.spread);
    const knownArgs = spreadIndex < 0 ? ref.call.args : ref.call.args.slice(0, spreadIndex);
    return knownArgs.flatMap((argument, index) => {
      const choices = signature.args[index]?.oneOf;
      const value = argument.literal;
      if (!choices || value === undefined || (action === 'toggleAppMode' && value === '')) return [];
      if (typeof value === 'string' && choices.includes(value)) return [];
      const match = typeof value === 'string' ? closestName(value, choices) : null;
      const name = value !== null && typeof value === 'object' ? 'This value' : String(value);
      return [
        {
          ruleId: 'invalid-argument-choice',
          level: 'error' as const,
          from: argument.from,
          to: argument.to,
          path: 'actions.' + action + '.' + index,
          message: name + " isn't one of the choices",
          help: 'Use ' + choiceList(choices) + '.',
          ...(match ? { fix: { label: 'Change to ' + match, insert: match } } : {}),
        },
      ];
    });
  });
}
