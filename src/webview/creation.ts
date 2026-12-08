import type { DiagramBlock, DiagramElement, ElementPlacement } from '../shared/protocol';

/** Content-derived IDs can move to a different declaration when an earlier sibling is inserted.
 * Match the original declarations in their source and parent order before placing the new one. */
export function matchCreation(before: DiagramBlock, after: DiagramBlock) {
  const oldLines = before.source.split(/\r?\n/), newLines = after.source.split(/\r?\n/);
  let prefix = 0, suffix = 0;
  while (prefix < Math.min(oldLines.length, newLines.length) && oldLines[prefix] === newLines[prefix]) prefix++;
  while (suffix < Math.min(oldLines.length, newLines.length) - prefix && oldLines.at(-1 - suffix) === newLines.at(-1 - suffix)) suffix++;
  const identity = (element: DiagramElement, parent = element.parentId) => JSON.stringify([parent, element.kind, element.name]);
  const groups = new Map<string, DiagramElement[]>();
  for (const element of after.elements) {
    const key = identity(element), group = groups.get(key);
    if (group) group.push(element); else groups.set(key, [element]);
  }
  const ids = new Map<string, string>(), used = new Set<string>();
  for (const element of before.elements) {
    const line = element.startLine - before.startLine;
    const shifted = line < prefix ? line : line >= oldLines.length - suffix ? line + newLines.length - oldLines.length : undefined;
    const parent = element.parentId && (ids.get(element.parentId) ?? element.parentId);
    const group = groups.get(identity(element, parent));
    const match = group?.find(item => !used.has(item.id) && item.startLine - after.startLine === shifted)
      ?? group?.find(item => !used.has(item.id) && item.id === element.id)
      ?? group?.find(item => !used.has(item.id));
    if (match) { ids.set(element.id, match.id); used.add(match.id); }
  }
  return { ids, additions: after.elements.filter(item => !used.has(item.id)) };
}

export function remapPlacements(ids: Map<string, string>, saved: Record<string, ElementPlacement>) {
  const moved = [...ids].filter(([from, to]) => from !== to && Object.hasOwn(saved, from));
  const original = { ...saved };
  for (const [from] of moved) delete saved[from];
  for (const [from, to] of moved) saved[to] = original[from];
  return moved.length > 0;
}

