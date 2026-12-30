import { renderHook, act } from '@testing-library/react';

import { useOnDatasourcePush } from '../useOnDatasourcePush';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';

const setPushAt = (value) => act(() => useWorkspaceBranchesStore.setState({ lastDatasourcePushAt: value }));

describe('useOnDatasourcePush', () => {
  beforeEach(() => useWorkspaceBranchesStore.setState({ lastDatasourcePushAt: null }));

  it('does not fire on mount', () => {
    const onPush = jest.fn();
    renderHook(() => useOnDatasourcePush(onPush));
    expect(onPush).not.toHaveBeenCalled();
  });

  it('does not fire for a push that happened before mount', () => {
    useWorkspaceBranchesStore.setState({ lastDatasourcePushAt: 111 });
    const onPush = jest.fn();
    renderHook(() => useOnDatasourcePush(onPush));
    expect(onPush).not.toHaveBeenCalled();
  });

  it('fires once per datasource push', () => {
    const onPush = jest.fn();
    renderHook(() => useOnDatasourcePush(onPush));
    setPushAt(222);
    expect(onPush).toHaveBeenCalledTimes(1);
    setPushAt(333);
    expect(onPush).toHaveBeenCalledTimes(2);
  });

  it('calls the latest callback, not the one from the first render', () => {
    const first = jest.fn();
    const second = jest.fn();
    const { rerender } = renderHook(({ cb }) => useOnDatasourcePush(cb), { initialProps: { cb: first } });
    rerender({ cb: second });
    setPushAt(444);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });
});
