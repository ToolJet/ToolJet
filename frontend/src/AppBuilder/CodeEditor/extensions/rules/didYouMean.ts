function editDistance(left: string, right: string): number {
  let beforePrevious: number[] = [];
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let i = 1; i <= left.length; i++) {
    const row = [i];
    for (let j = 1; j <= right.length; j++) {
      row[j] = Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + Number(left[i - 1] !== right[j - 1]));
      if (i > 1 && j > 1 && left[i - 1] === right[j - 2] && left[i - 2] === right[j - 1]) {
        row[j] = Math.min(row[j], beforePrevious[j - 2] + 1);
      }
    }
    beforePrevious = previous;
    previous = row;
  }
  return previous[right.length];
}

export function closestName(name: string, candidates: readonly string[]): string | null {
  let best = null;
  let distance = name.length <= 4 ? 2 : 3;
  const target = name.toLowerCase();
  for (const candidate of candidates) {
    if (candidate === name || Math.abs(candidate.length - name.length) > distance) continue;
    const edits = editDistance(target, candidate.toLowerCase());
    if (edits < distance) {
      best = candidate;
      distance = edits;
    } else if (edits === distance) {
      best = null;
    }
  }
  return best;
}
