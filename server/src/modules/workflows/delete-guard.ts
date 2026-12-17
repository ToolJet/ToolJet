import { BadRequestException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { App } from '@entities/app.entity';
import { WorkspaceBranch } from '@entities/workspace_branch.entity';
import { APP_TYPES } from '@modules/apps/constants';
import { findWorkflowUses } from './dependents.repository';

// A delete removes the workflow from every branch, so the guard reads the dependents lookup at every-branch scope: it
// refuses exactly when `GET /workflows/:id/dependents?scope=all` lists someone. Stubs, other workspaces and the
// workflow itself are never listed. Schedules and webhooks are not dependents, and a version delete is not guarded.

const NAME_LIMIT = 5;

// Apps, modules and workflows calling the workflow on any branch of its workspace, one name each, by name.
export async function findWorkflowConsumerNames(manager: EntityManager, workflow: App): Promise<string[]> {
  const branch = await manager.findOne(WorkspaceBranch, {
    where: { organizationId: workflow.organizationId, isDefault: true },
    select: ['id'],
  });
  const rows = await findWorkflowUses(manager, {
    workflowId: workflow.id,
    coRelationId: workflow.co_relation_id,
    organizationId: workflow.organizationId,
    branchId: branch?.id,
    defaultBranchId: branch?.id,
    allBranches: true,
    checkReleased: false,
    types: [APP_TYPES.FRONT_END, APP_TYPES.MODULE, APP_TYPES.WORKFLOW],
  });
  const names = new Map(rows.map((row) => [row.id, row.name ?? 'Unnamed app']));
  return [...names.values()];
}

// Refuses (400) a delete of a workflow that something calls, naming up to five callers.
export async function assertWorkflowNotInUse(manager: EntityManager, workflow: App): Promise<void> {
  const names = await findWorkflowConsumerNames(manager, workflow);
  if (!names.length) return;
  const lines = [
    ...names.slice(0, NAME_LIMIT),
    names.length > NAME_LIMIT ? `and ${names.length - NAME_LIMIT} more` : null,
  ];
  throw new BadRequestException(`Cannot delete this workflow.\nUsed by:\n${lines.filter(Boolean).join('\n')}`);
}
