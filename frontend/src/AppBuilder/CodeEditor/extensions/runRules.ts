import { parseRegion, regionsFor } from './bindings';
import type { FieldContext } from './fieldContext';
import { referencesIn } from './references';
import { PHASE_1_RULES, type Rule } from './rules';
import { WARNING_RULES } from './rules/warnings';
import type { CodeHinterDiagnostic, Range, Reference } from './types';

const rulesForEditor = [...PHASE_1_RULES, ...WARNING_RULES];

export function runRules(text: string, context: FieldContext, rules: Rule[] = rulesForEditor): CodeHinterDiagnostic[] {
  const references: Reference[] = [];
  const syntaxErrors: Range[] = [];
  for (const region of regionsFor(text, context.mode)) {
    if (!text.slice(region.from, region.to).trim()) continue;
    const { tree, offset } = parseRegion(text, region, context.mode);
    references.push(...referencesIn(tree, text, offset));
    const first = syntaxErrors.length;
    tree.iterate({
      enter(node) {
        if (!node.type.isError || syntaxErrors.length > first) return;
        let from = offset + node.from;
        const to = offset + node.to;
        if (from === to && from > region.from) from--;
        syntaxErrors.push({ from, to });
      },
    });
  }
  const diagnostics = rules.flatMap((rule) => {
    try {
      return rule.check(references, context, syntaxErrors);
    } catch {
      // A rule failure must never prevent other diagnostics or interfere with the editor.
      return [];
    }
  });
  return diagnostics.sort((a, b) => Number(a.level === 'warning') - Number(b.level === 'warning') || a.from - b.from);
}
