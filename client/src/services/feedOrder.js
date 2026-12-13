/** Restore the stored snapshot order and discard ids that are no longer visible. */
export function restoreSnapshotOrder(ids, rows) {
  const byId = new Map((rows || []).map((row) => [row.id, row]));
  const seen = new Set();
  return (ids || []).filter((id) => {
    if (!id || seen.has(id) || !byId.has(id)) return false;
    seen.add(id);
    return true;
  }).map((id) => byId.get(id));
}
