import { useMutation, useQueryClient } from '@tanstack/react-query';
import { orgConstantsV2Service } from '@/_services/organization_constants_v2.service';
import type {
  ConstantsListResponse,
  CreateConstantBody,
  UpdateConstantBody,
} from '@/_services/types/organizationConstantsV2.types';
import {
  MAX_DEVICE_PINS,
  isEnvConstantId,
  readLocalPins,
  writeLocalPins,
  type LocalPins,
  type PinScope,
} from '../helpers/localPins';
import { insertPins, movePinnedId, orderRows } from '../helpers/pinOrder';
import { CONSTANTS_KEY, CONSTANTS_LIST_KEY, type ConstantsListView } from './useConstantsList';

// The next list fetch reads device pins back from storage, so a failed write must reach the caller.
const saveDevicePins = (scope: PinScope, pins: LocalPins): void => {
  if (pins.Global.length > MAX_DEVICE_PINS || pins.Secret.length > MAX_DEVICE_PINS) {
    throw new Error(`You can pin up to ${MAX_DEVICE_PINS} environment constants per tab on this device`);
  }
  if (!writeLocalPins(scope, pins)) throw new Error('Could not save pins on this device');
};

interface ReorderVariables {
  queryKey: readonly unknown[];
  next: string[];
  isEnv: boolean;
}

// Every write marks the constants lists stale and awaits the refetch of the one on screen, so a caller resolves
// once the rows are current. Rows stay visible meanwhile: a refetch of the same view never shows the skeleton.
export function useConstantsMutations(view: ConstantsListView, queryKey: readonly unknown[]) {
  const queryClient = useQueryClient();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: CONSTANTS_KEY });
  const loaded = () => queryClient.getQueryData<ConstantsListResponse>(queryKey);

  const create = useMutation({
    mutationFn: (body: CreateConstantBody) => orgConstantsV2Service.create(body),
    onSuccess: invalidate,
  });

  const update = useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateConstantBody }) => orgConstantsV2Service.update(id, body),
    onSuccess: invalidate,
  });

  const bulkDelete = useMutation({
    mutationFn: (ids: string[]) => orgConstantsV2Service.bulkDelete(ids),
    onSuccess: (result) => {
      const removed = new Set(result.deleted_ids);
      queryClient.setQueriesData<ConstantsListResponse>({ queryKey: CONSTANTS_LIST_KEY }, (old) => {
        if (!old) return old;
        const items = old.items.filter((item) => !removed.has(item.id));
        return { ...old, items, total: old.total - (old.items.length - items.length) };
      });
      // The list steps back a page when the deletes emptied the one the user was on.
      return invalidate();
    },
  });

  // Workspace constants are pinned on the server; `.env` ones have no row there, so they stay on this device.
  const pin = useMutation({
    mutationFn: async (ids: string[]) => {
      const { type, sort, pinScope } = view;
      const workspaceIds = ids.filter((id) => !isEnvConstantId(id));
      const envIds = ids.filter(isEnvConstantId);
      if (workspaceIds.length) await orgConstantsV2Service.pin({ type, constantIds: workspaceIds, sort });
      if (envIds.length) {
        const local = readLocalPins(pinScope);
        // Compared against the loaded rows and the saved pins, whose names are in their ids.
        local[type] = insertPins(local[type], loaded()?.items ?? [], envIds, sort);
        saveDevicePins(pinScope, local);
      }
    },
    onSettled: invalidate,
  });

  const unpin = useMutation({
    mutationFn: async (ids: string[]) => {
      const { type, pinScope } = view;
      // Every delete runs to the end, so the refetch afterwards shows which ones took effect.
      const results = await Promise.allSettled(
        ids.filter((id) => !isEnvConstantId(id)).map((id) => orgConstantsV2Service.unpin(id))
      );
      let failure: unknown = results.find((result) => result.status === 'rejected')?.reason ?? null;
      const removed = new Set(ids.filter(isEnvConstantId));
      if (removed.size) {
        const local = readLocalPins(pinScope);
        local[type] = local[type].filter((id) => !removed.has(id));
        try {
          saveDevicePins(pinScope, local);
        } catch (error) {
          failure ??= error;
        }
      }
      if (failure) throw failure;
    },
    onSettled: invalidate,
  });

  // One scope: reorder saves run one after another, so the server always ends on the last order the user made.
  // `onMutate` runs at once (the drag feels instant); `mutationFn` waits its turn. A failure does not block the next.
  const reorder = useMutation({
    scope: { id: 'constants-reorder' },
    mutationFn: async ({ next, isEnv }: ReorderVariables) => {
      const { type, pinScope } = view;
      if (isEnv) {
        const local = readLocalPins(pinScope);
        const moved = next.filter(isEnvConstantId).filter((pinId) => local[type].includes(pinId));
        // Local pins that are not on this page keep their slots.
        let slot = 0;
        local[type] = local[type].map((pinId) => (moved.includes(pinId) ? moved[slot++] : pinId));
        saveDevicePins(pinScope, local);
      } else {
        await orgConstantsV2Service.reorderPins({
          type,
          constantIds: next.filter((pinId) => !isEnvConstantId(pinId)),
        });
      }
    },
    onMutate: async ({ queryKey: key, next }: ReorderVariables) => {
      // A fetch already in flight would land after this and put the old order back.
      await queryClient.cancelQueries({ queryKey: key });
      queryClient.setQueryData<ConstantsListResponse>(key, (old) =>
        old ? { ...old, items: orderRows(old.items, next).rows } : old
      );
    },
    // The success path needs no refetch: the screen already shows what was saved.
    onError: invalidate,
  });

  // `toIndex` counts among the pins on the loaded page, and a pin stays inside its own group: workspace pins above
  // `.env` pins. Rejects after restoring the saved order.
  const movePin = async (id: string, toIndex: number): Promise<void> => {
    const data = loaded();
    if (!data) return;
    const current = data.items.filter((item) => item.pinned).map((item) => item.id);
    const workspaceCount = current.filter((pinId) => !isEnvConstantId(pinId)).length;
    const isEnv = isEnvConstantId(id);
    const [first, last] = isEnv ? [workspaceCount, current.length - 1] : [0, workspaceCount - 1];
    const next = movePinnedId(
      current,
      data.items.map((item) => item.id),
      id,
      Math.min(Math.max(toIndex, first), last)
    );
    await reorder.mutateAsync({ queryKey, next, isEnv });
  };

  return {
    createConstant: create.mutateAsync,
    updateConstant: (id: string, body: UpdateConstantBody) => update.mutateAsync({ id, body }),
    bulkDeleteConstants: bulkDelete.mutateAsync,
    pinConstants: pin.mutateAsync,
    unpinConstants: unpin.mutateAsync,
    movePin,
  };
}
