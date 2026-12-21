import { UnprocessableEntityException } from '@nestjs/common';
import { ALL_ENVIRONMENTS_V2, ConstantValueV2Dto } from '../dto/v2';

export interface ConstantValueWriteV2 {
  value: string;
  environmentIds: string[];
}

/**
 * The writes a `values` list stands for, one per distinct value (spec: Workspace Constants, create business rules).
 * `*` means every environment and stands alone; an environment may appear once and must belong to the workspace.
 */
export const planConstantValuesV2 = (
  values: ConstantValueV2Dto[],
  workspaceEnvironmentIds: string[]
): ConstantValueWriteV2[] => {
  if (values.some(({ environment_id }) => environment_id === ALL_ENVIRONMENTS_V2)) {
    if (values.length > 1) {
      throw new UnprocessableEntityException(`environment_id "${ALL_ENVIRONMENTS_V2}" cannot be combined with others`);
    }
    return [{ value: values[0].value, environmentIds: [...workspaceEnvironmentIds] }];
  }

  const writes = new Map<string, string[]>();
  const seen = new Set<string>();
  for (const { environment_id: environmentId, value } of values) {
    if (seen.has(environmentId)) {
      throw new UnprocessableEntityException(`environment_id ${environmentId} appears more than once`);
    }
    if (!workspaceEnvironmentIds.includes(environmentId)) {
      throw new UnprocessableEntityException(`environment_id ${environmentId} is not an environment of this workspace`);
    }
    seen.add(environmentId);
    writes.set(value, [...(writes.get(value) ?? []), environmentId]);
  }
  return [...writes.entries()].map(([value, environmentIds]) => ({ value, environmentIds }));
};
