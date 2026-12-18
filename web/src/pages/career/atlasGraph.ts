import { ExtensionCategory, Graph, Quadratic, register, type GraphData, type NodeData, type EdgeData } from '@antv/g6';

export interface Role {
  id: string;
  name: string;
  count: number;
  skills: string[];
  anchor?: string;
}
export interface Link {
  occupation_id: string;
  name: string;
  weight: number;
}
export interface Scene {
  roles: Role[];
  center?: Role;
  links: Link[];
  path: string[];
  radial: boolean;
  motion: boolean;
}

class Signal extends Quadratic {
  onCreate() {
    const line = this.getShape('key');
    line.animate([
      { lineDashOffset: 0, opacity: 0 },
      { lineDashOffset: -84, opacity: 1 },
      { lineDashOffset: -168, opacity: 0 },
    ], { duration: 1700, iterations: 2, delay: Number(this.id.split('-')[1]) * 150 });
  }
}
register(ExtensionCategory.EDGE, 'atlas-signal', Signal);

function constellations(roles: Role[]) {
  const parents = new Map(roles.map(role => [role.id, role.id]));
  function root(id: string) {
    while (parents.has(id) && parents.get(id) !== id) id = parents.get(id)!;
    return id;
  }
  for (const role of roles) {
    if (role.anchor && parents.has(role.anchor)) parents.set(root(role.id), root(role.anchor));
  }
  const groups = new Map<string, Role[]>();
  for (const role of roles) {
    const key = root(role.id);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(role);
  }
  return [...groups.values()].sort((left, right) => right.length - left.length);
}

export function sceneData(scene: Scene, host: HTMLElement): GraphData {
  const { roles, links, center, path, motion, radial } = scene;
  const css = getComputedStyle(host);
  const color = (key: string) => css.getPropertyValue('--atlas-' + key).trim();
  const width = host.clientWidth;
  const height = host.clientHeight;
  const compact = width < 560;
  const nodes: NodeData[] = [];
  const edges: EdgeData[] = [];
  const detailed = Boolean(center);
  function star(role: Role, left: number, top: number, size: number, group: number, label: boolean, primary = false) {
    const tint = color('hue' + (group % 7));
    const name = role.name;
    const limit = compact ? 6 : 16;
    nodes.push({
      id: role.id, data: { name },
      style: {
        x: left, y: top, size, fill: tint, stroke: color('ink'), lineWidth: primary ? 2 : size > 10 ? 1 : 0,
        cursor: role.id === 'self' ? 'default' : 'pointer',
        shadowColor: tint, shadowBlur: primary ? 29 : size > 6 ? 11 : 0,
        halo: primary || label, haloFill: tint, haloFillOpacity: 0.12, haloLineWidth: primary ? 18 : 6,
        haloStroke: tint, haloStrokeOpacity: 0.15,
        labelText: label ? name.length > limit ? name.slice(0, limit) + '…' : name : '',
        labelPlacement: 'bottom', labelOffsetY: primary ? 16 : 8,
        labelFontSize: primary ? 16 : compact ? 11 : 13, labelFontWeight: primary ? 700 : 500,
        labelFill: color('ink'), labelStroke: color('sky'), labelLineWidth: 3,
        zIndex: primary ? 12 : label ? 10 : 1,
      },
    });
  }
  function connect(source: string, target: string, group: number, step: number, weight: number) {
    edges.push({
      source, target, type: 'quadratic',
      id: path.length ? 'step-' + step + '-' + source + '-' + target : 'line-' + source + '-' + target,
      style: {
        stroke: color('hue' + (group % 7)), strokeOpacity: detailed ? 0.74 : 0.34,
        curveOffset: detailed ? 18 : 4, lineWidth: detailed ? 0.6 + weight * 2 : 0.75,
        zIndex: detailed ? step : 0, endArrow: path.length > 0,
      },
    });
    if (detailed && motion) {
      edges.push({
        id: 'signal-' + step + '-' + source + '-' + target, source, target, type: 'atlas-signal',
        style: {
          stroke: color('ink'), curveOffset: 18, lineDash: [4, 80],
          lineCap: 'round', lineWidth: 3, pointerEvents: 'none', zIndex: step + 1,
        },
      });
    }
  }
  if (path.length) {
    const columns = Math.min(path.length, Math.max(2, Math.floor(width / 155)));
    const rows = Math.ceil(path.length / columns);
    path.forEach((id, index) => {
      const row = Math.floor(index / columns);
      const col = row % 2 ? columns - 1 - index % columns : index % columns;
      const left = width * (col + 0.5) / columns;
      const top = height / 2 + (row - (rows - 1) / 2) * 126 + (col % 2 ? 16 : -16) - 14;
      star(roles.find(role => role.id === id)!, left, top, 22, index, true, index === 0 || index === path.length - 1);
      if (index) connect(path[index - 1], id, index, index, 0.8);
    });
  } else if (center) {
    star(center, width / 2, height / 2 - 14, 34, 0, true, true);
    links.forEach((link, index) => {
      const angle = Math.PI * 2 * index / links.length - Math.PI / 2;
      const left = width / 2 + Math.cos(angle) * Math.min(width * 0.36, height * 0.54);
      const top = height / 2 - 14 + Math.sin(angle) * height * 0.345;
      const role = roles.find(item => item.id === link.occupation_id)!;
      star(role, left, top, 12 + 13 * link.weight, index + 1, true);
      connect(center.id, role.id, index + 1, index, link.weight);
    });
  } else {
    const groups = constellations(roles);
    const seen = new Set<string>();
    const lanes = Array.from({ length: 7 }, () => [] as Role[]);
    for (const group of groups) {
      const lane = lanes.reduce((best, next) => best.length <= next.length ? best : next);
      lane.push(...group);
    }
    const span = Math.min(width * 0.92, height * 1.32);
    lanes.forEach((lane, group) => {
      const angle = Math.PI * (group - 1) / 3;
      const dx = group ? span * Math.cos(angle) * 0.333 : 0;
      const dy = group ? Math.min(height, width * 1.4) * Math.sin(angle) * 0.362 : 0;
      lane.forEach((role, index) => {
        const radius = Math.sqrt(index / lane.length) * span * 0.157;
        const phase = index * 2.39996 + group;
        const ring = 0.21 + 0.26 * Math.sqrt(index / lane.length);
        const theta = (group + 0.5 + 0.94 * ((index * 0.618) % 1 - 0.5)) * 2 * Math.PI / 7;
        const left = width / 2 + (radial ? Math.cos(theta) * ring * width : dx + radius * Math.cos(phase));
        const top = height / 2 + (radial ? Math.sin(theta) * ring * height : dy + radius * Math.sin(phase) * 0.76);
        star(role, left, top, index ? Math.min(10, 3 + Math.sqrt(role.count) / 3) : 16, group, index === 0);
        if (role.anchor && !seen.has(role.anchor + '/' + role.id)) {
          connect(role.id, role.anchor, group, 0, 0);
          seen.add(role.id + '/' + role.anchor);
        }
      });
    });
  }
  return { nodes, edges };
}

export function createGraph(host: HTMLElement, select: (id: string) => void, motion: boolean) {
  const graph = new Graph({
    container: host, width: host.clientWidth, height: host.clientHeight,
    animation: motion ? { duration: 480, easing: 'ease-in-out' } : false,
    zoomRange: [0.25, 5],
    behaviors: ['drag-canvas', 'zoom-canvas', 'drag-element', {
      type: 'hover-activate', degree: 1, state: 'active', inactiveState: 'dim',
    }],
    node: {
      state: {
        active: { halo: true, haloLineWidth: 12, lineWidth: 2, labelText: data => String(data.data?.name || '') },
        dim: { opacity: 0.24 },
      },
    },
    edge: { state: { dim: { opacity: 0.08 }, active: { lineWidth: 2.5, strokeOpacity: 1 } } },
  });
  graph.on('node:click', event => {
    if (!('target' in event)) return;
    const id = (event.target as { id: string }).id;
    if (id !== 'self') select(id);
  });
  return graph;
}
