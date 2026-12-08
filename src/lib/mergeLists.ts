function uniqueIds<T>(list: T[], identity: (entry: T) => string, allow: (id: string) => boolean): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of list) {
    const id = identity(entry);
    if (!allow(id) || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

export function mergeLists<T>(base: T[], local: T[], remote: T[], identity: (entry: T) => string): T[] {
  const before = new Map(base.map(entry => [identity(entry), JSON.stringify(entry)]));
  const current = new Map(local.map(entry => [identity(entry), entry]));
  const merged = new Map(remote.map(entry => {
    const id = identity(entry);
    const previous = current.get(id);
    return [id, previous !== undefined && JSON.stringify(previous) === JSON.stringify(entry) ? previous : entry] as const;
  }));
  for (const id of before.keys()) {
    if (!current.has(id)) merged.delete(id);
  }
  for (const [id, entry] of current) {
    if (before.get(id) !== JSON.stringify(entry)) merged.set(id, entry);
  }

  // Keep a pure local reorder of surviving base items when remote did not reorder them
  // (e.g. a concurrent remote add while a local drag/move is waiting to flush).
  const shared = (id: string) => merged.has(id) && before.has(id) && current.has(id);
  const baseOrder = uniqueIds(base, identity, shared);
  const localOrder = uniqueIds(local, identity, shared);
  const remoteOrder = uniqueIds(remote, identity, shared);
  const sameOrder = (a: string[], b: string[]) => a.length === b.length && a.every((id, i) => id === b[i]);

  if (baseOrder.length > 1 && !sameOrder(localOrder, baseOrder) && sameOrder(remoteOrder, baseOrder)) {
    const reordered = new Set(localOrder);
    let idx = 0;
    return [...merged.keys()].map(id => (reordered.has(id) ? merged.get(localOrder[idx++])! : merged.get(id)!));
  }

  return [...merged.values()];
}
