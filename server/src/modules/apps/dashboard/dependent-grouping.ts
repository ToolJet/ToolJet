interface DependentUse {
  row: {
    id: string;
    use_branch_id: string;
    pin: string;
    in_released_version: boolean;
  };
}

// Preserve the SQL order of matching apps and prefer the default branch for the representative use.
export function groupDependentsByApp<Use extends DependentUse>(
  uses: Use[],
  defaultBranchId: string,
  matches: (use: Use) => boolean
) {
  const apps = new Map<string, Use[]>();
  for (const use of uses) {
    if (!matches(use)) continue;
    apps.set(use.row.id, [...(apps.get(use.row.id) ?? []), use]);
  }
  const byBranch = (x: string, y: string) =>
    Number(y === defaultBranchId) - Number(x === defaultBranchId) || x.localeCompare(y);
  return [...apps.values()].map((list) => {
    const shown = [...list].sort(
      (a, b) => byBranch(a.row.use_branch_id, b.row.use_branch_id) || a.row.pin.localeCompare(b.row.pin)
    )[0];
    return {
      shown,
      branchId: shown.row.use_branch_id,
      released: list.some((u) => u.row.in_released_version),
    };
  });
}
