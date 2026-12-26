/**
 * Sweep closed y intervals in lower-endpoint order. Once another edge starts
 * above this one, no later edge can overlap it. Store each pair in the earlier
 * input row, then restore column order so equal-y pins and swaps stay stable.
 * Keep the direct scan for small inputs or more than eight pairs per edge on
 * average. The index and the work to discover a dense case are both linear.
 */
export function scanlineCandidates(
  edges: readonly { readonly ay: number; readonly by: number }[],
  byLower: readonly number[],
): number[][] | undefined {
  if (edges.length < 128) return undefined;
  const rows: number[][] = edges.map(() => []);
  let remaining = edges.length * 8;
  for (let k = 0; k < byLower.length; k++) {
    const i = byLower[k];
    const high = Math.max(edges[i].ay, edges[i].by);
    for (let next = k + 1; next < byLower.length; next++) {
      const j = byLower[next];
      if (Math.min(edges[j].ay, edges[j].by) > high) break;
      if (remaining-- === 0) return undefined;
      rows[Math.min(i, j)].push(Math.max(i, j));
    }
  }
  for (const row of rows) row.sort((a, b) => a - b);
  return rows;
}
