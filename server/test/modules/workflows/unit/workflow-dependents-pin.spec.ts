import { isFloatingPin, resolveWorkflowPins, WorkflowVersionRow } from '@modules/workflows/dependents.pin';
import { DRAFT_SENTINEL, WORKFLOW_CURRENT_BRANCH_SENTINEL } from '@modules/versions/ref-sentinels';

const published = (name: string): WorkflowVersionRow => ({ id: `id-${name}-p`, name, status: 'PUBLISHED' });
const draft = (name: string): WorkflowVersionRow => ({ id: `id-${name}-d`, name, status: 'DRAFT' });

/** @group platform */
describe('isFloatingPin', () => {
  it.each([
    ['empty', '', true],
    ['default-branch draft sentinel', DRAFT_SENTINEL, true],
    ['current-branch sentinel', WORKFLOW_CURRENT_BRANCH_SENTINEL, true],
    ['version name', 'v1', false],
    ['free text', 'my version', false],
  ])('should treat %s as %s', (_label, pin, expected) => {
    expect(isFloatingPin(pin)).toBe(expected);
  });
});

/** @group platform */
describe('resolveWorkflowPins', () => {
  it('should resolve a floating pin to the released version name', () => {
    const resolved = resolveWorkflowPins(['', DRAFT_SENTINEL, WORKFLOW_CURRENT_BRANCH_SENTINEL], [], 'v2');

    for (const pin of ['', DRAFT_SENTINEL, WORKFLOW_CURRENT_BRANCH_SENTINEL]) {
      expect(resolved.get(pin)).toEqual({ kind: 'released-floating', name: 'v2' });
    }
  });

  it('should leave the name null for a floating pin when nothing is released', () => {
    expect(resolveWorkflowPins([''], [], null).get('')).toEqual({ kind: 'released-floating', name: null });
  });

  it('should resolve a named pin to a published version', () => {
    expect(resolveWorkflowPins(['v1'], [published('v1')], 'v2').get('v1')).toEqual({ kind: 'version', name: 'v1' });
  });

  it('should prefer the published version over a draft of the same name', () => {
    const resolved = resolveWorkflowPins(['v1'], [draft('v1'), published('v1')], null);

    expect(resolved.get('v1')).toEqual({ kind: 'version', name: 'v1' });
  });

  it('should classify a named pin that only matches a draft as a draft', () => {
    expect(resolveWorkflowPins(['next'], [draft('next')], 'v2').get('next')).toEqual({ kind: 'draft', name: 'next' });
  });

  it('should keep the name of a pin that matches no version', () => {
    expect(resolveWorkflowPins(['gone'], [published('v1')], 'v2').get('gone')).toEqual({
      kind: 'version',
      name: 'gone',
    });
  });

  it('should not map a named pin to the released version', () => {
    expect(resolveWorkflowPins(['v1'], [published('v1'), published('v2')], 'v2').get('v1')?.name).toBe('v1');
  });
});
