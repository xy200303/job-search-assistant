import { Graph } from '@cosmos.gl/graph';

export interface Role {
  id: string;
  name: string;
  count: number;
  skills: string[];
}
export interface Edge { source: string; target: string; weight: number }
export interface Link {
  occupation_id: string;
  name: string;
  weight: number;
}
export interface Scene {
  roles: Role[];
  edges: Edge[];
  center?: Role;
  links: Link[];
  path: string[];
}

export function sceneData({ roles, edges, center, links, path }: Scene) {
  const byId = new Map(roles.map(role => [role.id, role]));
  const nodes = path.length ? path.map(id => byId.get(id)!)
    : center ? [center, ...links.map(link => byId.get(link.occupation_id)!)] : roles;
  const relations = path.length ? path.slice(1).map((target, index) => ({ source: path[index], target, weight: 1 }))
    : center ? links.map(link => ({ source: center.id, target: link.occupation_id, weight: link.weight })) : edges;
  const indices = new Map(nodes.map((role, index) => [role.id, index]));
  const connections = relations.map(edge => ({
    from: indices.get(edge.source)!, to: indices.get(edge.target)!, weight: edge.weight,
  }));
  const detail = !!center || !!path.length;
  const sizes = nodes.map((role, index) => detail ? index ? 8 : 13 : 2 + Math.min(9, Math.sqrt(role.count) * 0.24));
  return { nodes, connections, sizes, detail, route: !!path.length };
}

type Model = ReturnType<typeof sceneData>;

function initialPositions({ nodes, connections, route, detail }: Model) {
  const positions = new Float32Array(nodes.length * 2);
  const radius = detail ? 70 : 18 * Math.sqrt(nodes.length);
  nodes.forEach((_, index) => {
    const distance = radius * Math.sqrt(index / nodes.length);
    positions[index * 2] = route ? index * 65 : distance * Math.cos(index * 2.4);
    positions[index * 2 + 1] = route ? (index % 2) * 20 : distance * Math.sin(index * 2.4);
  });
  if (!detail) {
    const delta = new Float32Array(positions.length);
    for (let step = 0; step < 45; step++) {
      delta.fill(0);
      for (const { from, to, weight } of connections) {
        for (let axis = 0; axis < 2; axis++) {
          const force = (positions[to * 2 + axis] - positions[from * 2 + axis]) * weight * 0.014;
          delta[from * 2 + axis] += force;
          delta[to * 2 + axis] -= force;
        }
      }
      for (let index = 0; index < positions.length; index += 2) {
        for (let sample = 1; sample <= 20; sample++) {
          const other = (index + 2 * (step * 31 + sample * 97)) % positions.length;
          const dx = positions[index] - positions[other];
          const dy = positions[index + 1] - positions[other + 1];
          const strength = 38 / (dx * dx + dy * dy + 16);
          delta[index] += dx * strength;
          delta[index + 1] += dy * strength;
        }
      }
      for (let index = 0; index < positions.length; index++) positions[index] += Math.min(20, Math.max(-20, delta[index]));
    }
  }
  for (let index = 0; index < positions.length; index++) positions[index] += 2048;
  return positions;
}

function palette(host: HTMLElement) {
  const style = getComputedStyle(host);
  const color = (key: string) => style.getPropertyValue('--atlas-' + key).trim();
  return { sky: color('sky'), ink: color('ink'), hues: Array.from({ length: 7 }, (_, index) => color('hue' + index)) };
}

function group(role: Role) {
  let hash = 0;
  for (const char of role.skills[0] || role.name) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return hash % 7;
}

function labels(host: HTMLElement, model: Model) {
  const layer = document.createElement('canvas');
  layer.className = 'atlas-labels';
  host.append(layer);
  const context = layer.getContext('2d')!;
  const order = model.nodes.map((_, index) => index);
  const font = getComputedStyle(host).fontFamily;
  const { ink, sky } = palette(host);
  return (position: (index: number) => number[] | undefined, hovered?: number) => {
    const width = host.clientWidth;
    const height = host.clientHeight;
    const ratio = window.devicePixelRatio || 1;
    if (layer.width !== Math.round(width * ratio) || layer.height !== Math.round(height * ratio)) {
      layer.width = Math.round(width * ratio);
      layer.height = Math.round(height * ratio);
    }
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);
    context.textAlign = 'center';
    context.lineJoin = 'round';
    context.lineWidth = 4;
    context.strokeStyle = sky;
    context.fillStyle = ink;
    const occupied: { left: number; right: number; top: number }[] = [];
    const limit = model.detail ? order.length : Math.max(4, Math.min(24, Math.floor(width * height / 40000)));
    for (const index of hovered === undefined ? order : [hovered, ...order.filter(index => index !== hovered)]) {
      const point = position(index);
      if (!point) continue;
      const [left, top] = point;
      if (left < 0 || left > width || top < 0 || top > height) continue;
      const active = index === hovered;
      const name = model.nodes[index].name;
      const title = active || model.detail ? name : name.replace(/相关岗位(?=（|$)/, '');
      context.font = (active || model.detail ? '600 14px ' : '500 12px ') + font;
      const half = Math.min(context.measureText(title).width, width - 10) / 2;
      const center = Math.min(width - half - 4, Math.max(half + 4, left));
      const baseline = top + model.sizes[index] + 21 > height ? top - model.sizes[index] - 7 : top + model.sizes[index] + 16;
      if (!active && (Math.abs(left - center) > 10 || occupied.some(box =>
        Math.abs(box.top - baseline) < (model.detail ? 20 : 36) && center + half > box.left && center - half < box.right))) continue;
      occupied.push({ left: center - half - 12, right: center + half + 12, top: baseline });
      context.strokeText(title, center, baseline, width - 10);
      context.fillText(title, center, baseline, width - 10);
      if (occupied.length >= limit) break;
    }
  };
}

export function createGraph(host: HTMLDivElement, model: Model, select: (id: string) => void, motion: boolean, fail: () => void) {
  const { nodes, connections, sizes, detail, route } = model;
  const { sky, ink, hues } = palette(host);
  const holder = document.createElement('div');
  holder.className = 'atlas-renderer';
  host.replaceChildren(holder);
  const paint = labels(host, model);
  let disposed = false;
  let hovered: number | undefined;
  let frame = 0;
  let animate = motion;
  const refresh = () => {
    if (disposed || frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (!graph.isReady) return;
      const points = graph.getTrackedPointPositionsMap();
      paint(index => {
        const point = points.get(index);
        return point && graph.spaceToScreenPosition(point);
      }, hovered);
    });
  };
  function highlight(index?: number) {
    hovered = index;
    if (!detail) {
      graph.setConfigPartial({
        highlightedPointIndices: index === undefined ? undefined : [index, ...graph.getNeighboringPointIndices(index)],
        highlightedLinkIndices: index === undefined ? undefined : graph.getConnectedLinkIndices(index),
      });
    }
    refresh();
  }
  let settling = 0;
  const graph = new Graph(holder, {
    backgroundColor: sky, transitionDuration: 0, enableDrag: true, scalePointsOnZoom: false, scaleLinksOnZoom: false,
    pointGreyoutOpacity: 0.25, linkGreyoutOpacity: 0.08, hoveredPointRingColor: ink,
    linkColorInterpolateFromEndpoints: true, linkOpacity: detail ? 0.8 : 0.22,
    linkDefaultArrows: route, curvedLinks: detail, curvedLinkWeight: 0.18,
    simulationGravity: detail ? 0.04 : 0.12, simulationRepulsion: detail ? 0.8 : 1.5,
    simulationLinkDistance: detail ? 60 : 12, simulationLinkSpring: detail ? 0.7 : 0.35,
    simulationFriction: 0.82, simulationDecay: 16000, simulationCollision: 0.7,
    enableSimulation: motion, fitViewOnInit: false, randomSeed: 42,
    onZoomStart: (_, userDriven) => { if (userDriven) clearTimeout(settling); },
    onDragStart: () => clearTimeout(settling),
    onSimulationTick: refresh, onSimulationEnd: refresh, onZoom: refresh, onDrag: refresh,
    onPointClick: index => { if (nodes[index].id !== 'self') select(nodes[index].id); },
    onPointMouseOver: index => highlight(index), onPointMouseOut: () => highlight(),
  });
  const fit = (duration: number) => {
    if (!graph.isReady || disposed) return;
    if (nodes.length === 1) graph.zoomToPointByIndex(0, duration, 1);
    else graph.fitView(duration, detail ? 0.28 : 0.12);
    refresh();
  };
  const observer = new ResizeObserver(() => fit(0));
  void graph.ready.then(() => {
    if (disposed) return;
    graph.setPointPositions(initialPositions(model), true);
    graph.setPointColors(new Float32Array(nodes.flatMap((role, index) => {
      const hex = detail && !index ? ink : hues[group(role)];
      return [1, 3, 5].map(offset => parseInt(hex.slice(offset, offset + 2), 16) / 255).concat(1);
    })));
    graph.setPointSizes(new Float32Array(sizes.map(size => size * 1.35)));
    graph.setLinks(new Float32Array(connections.flatMap(edge => [edge.from, edge.to])));
    graph.setLinkWidths(new Float32Array(connections.map(edge => detail ? 1 + edge.weight * 2 : 0.2 + edge.weight)));
    graph.setLinkStrength(new Float32Array(connections.map(edge => edge.weight)));
    graph.trackPointPositionsByIndices(nodes.map((_, index) => index));
    graph.render(animate ? 0.65 : 0, 0);
    fit(0);
    observer.observe(host);
    if (animate) settling = window.setTimeout(() => fit(500), 1250);
  }).catch(() => { if (!disposed) fail(); });
  return {
    zoom: (factor: number) => {
      clearTimeout(settling);
      if (graph.isReady) graph.setZoomLevel(graph.getZoomLevel() * factor, animate ? 220 : 0);
    },
    fit: () => fit(animate ? 350 : 0),
    motion: (enabled: boolean) => {
      if (animate === enabled) return;
      animate = enabled;
      clearTimeout(settling);
      graph.setConfigPartial({ enableSimulation: enabled });
      if (enabled) graph.start(0.35);
      else graph.pause();
      refresh();
    },
    destroy: () => {
      disposed = true;
      observer.disconnect();
      clearTimeout(settling);
      cancelAnimationFrame(frame);
      graph.destroy();
      host.replaceChildren();
    },
  };
}
