export interface Edge { source: string; target: string; weight: number }

export function oneHop(center: string, edges: Edge[]) {
  const neighbors = new Map<string, number>();
  for (const { source, target, weight } of edges) {
    if (source === target || (source !== center && target !== center)) continue;
    const other = source === center ? target : source;
    neighbors.set(other, Math.max(neighbors.get(other) ?? weight, weight));
  }
  const ids = [...neighbors.keys()].sort((left, right) => neighbors.get(right)! - neighbors.get(left)!);
  const visible = (id: string) => id === center || neighbors.has(id);
  const links = edges.filter(({ source, target }) => source !== target && visible(source) && visible(target));
  return { ids, links, neighbors };
}
