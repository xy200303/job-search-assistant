import { Button, Select } from 'antd';
import { useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { careerApi, type CareerNetworkEdge, type CareerNetworkNode } from '@/api/careerApi';
import { useAuthStore } from '@/stores/useAuthStore';
import { CareerError, CareerLoading } from './CareerShared';
import { formatCareerCount } from './careerUtils';

const NEIGHBOR_LIMIT = 10;
const GRAPH_WIDTH = 760;
const GRAPH_HEIGHT = 520;
const FOCUS_X = 380;
const FOCUS_Y = 244;
const ORBIT_X = 225;
const ORBIT_Y = 160;

type PositionedNode = {
  node: CareerNetworkNode;
  x: number;
  y: number;
  radius: number;
};

function shortLabel(name: string): string {
  const chars = Array.from(name);
  return chars.length > 8 ? `${chars.slice(0, 8).join('')}…` : name;
}

function nodeRadius(count: number, focused: boolean): number {
  if (focused) return 29;
  return 13 + Math.min(13, Math.sqrt(Math.max(0, count)) / 3.4);
}

function neighborInfo(
  selectedId: string,
  edges: CareerNetworkEdge[],
  nodeById: Map<string, CareerNetworkNode>,
) {
  return edges
    .filter((edge) => edge.source === selectedId || edge.target === selectedId)
    .map((edge) => ({
      edge,
      other: nodeById.get(edge.source === selectedId ? edge.target : edge.source),
    }))
    .filter((item): item is { edge: CareerNetworkEdge; other: CareerNetworkNode } => Boolean(item.other))
    .sort((left, right) => right.edge.weight - left.edge.weight)
    .slice(0, NEIGHBOR_LIMIT);
}

export default function CareerNetworkPage() {
  const { t } = useTranslation();
  const accessToken = useAuthStore((s) => s.accessToken);
  const tenantId = useAuthStore((s) => s.tenantId);
  const [nodes, setNodes] = useState<CareerNetworkNode[]>([]);
  const [edges, setEdges] = useState<CareerNetworkEdge[]>([]);
  const [networkVersion, setNetworkVersion] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!accessToken) return undefined;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    void Promise.all([
      careerApi.getNetwork(accessToken, tenantId, controller.signal),
      careerApi.latestRecommendation(accessToken, tenantId, controller.signal).catch(() => null),
    ])
      .then(([network, recommendation]) => {
        if (controller.signal.aborted) return;
        setNodes(network.nodes);
        setEdges(network.edges);
        setNetworkVersion(network.version);
        const topOccupationId = recommendation?.occupations[0]?.occupation_id;
        setSelectedId((current) => {
          if (current && network.nodes.some((node) => node.id === current)) return current;
          if (topOccupationId && network.nodes.some((node) => node.id === topOccupationId)) {
            return topOccupationId;
          }
          return network.nodes[0]?.id ?? '';
        });
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : t('career.network.loadError'));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [accessToken, tenantId, reloadKey, t]);

  const nodeById = useMemo(() => new Map(nodes.map((node) => [node.id, node])), [nodes]);
  const selectedNode = nodeById.get(selectedId) ?? null;
  const neighbors = useMemo(
    () => (selectedNode ? neighborInfo(selectedNode.id, edges, nodeById) : []),
    [edges, nodeById, selectedNode],
  );

  const geometry = useMemo(() => {
    if (!selectedNode) return null;
    const positioned = new Map<string, PositionedNode>();
    positioned.set(selectedNode.id, {
      node: selectedNode,
      x: FOCUS_X,
      y: FOCUS_Y,
      radius: nodeRadius(selectedNode.posting_count, true),
    });
    const count = Math.max(neighbors.length, 1);
    neighbors.forEach((item, index) => {
      const angle = -Math.PI / 2 + (index * Math.PI * 2) / count;
      positioned.set(item.other.id, {
        node: item.other,
        x: FOCUS_X + Math.cos(angle) * ORBIT_X,
        y: FOCUS_Y + Math.sin(angle) * ORBIT_Y,
        radius: nodeRadius(item.other.posting_count, false),
      });
    });
    const visibleIds = new Set(positioned.keys());
    const links = edges.filter(
      (edge) => visibleIds.has(edge.source) && visibleIds.has(edge.target),
    );
    return { positioned, links };
  }, [edges, neighbors, selectedNode]);

  const focusNode = (nodeId: string) => {
    setSelectedId(nodeId);
  };

  const handleKeyDown = (event: KeyboardEvent<SVGGElement>, nodeId: string) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      focusNode(nodeId);
    }
  };

  const renderNodeLabel = (position: PositionedNode, isFocus: boolean) => {
    const { node, x, y, radius } = position;
    if (isFocus) {
      return (
        <text
          className="career-network-node-label"
          x={0}
          y={radius + 22}
          textAnchor="middle"
          dominantBaseline="middle"
          aria-hidden="true"
        >
          {shortLabel(node.name)}
        </text>
      );
    }
    const cos = (x - FOCUS_X) / ORBIT_X;
    const sin = (y - FOCUS_Y) / ORBIT_Y;
    let labelX = 0;
    let labelY: number;
    let anchor: 'start' | 'middle' | 'end' = 'middle';
    if (Math.abs(cos) >= 0.35) {
      labelX = cos > 0 ? radius + 10 : -(radius + 10);
      labelY = 4;
      anchor = cos > 0 ? 'start' : 'end';
    } else if (sin > 0) {
      labelY = radius + 17;
    } else {
      labelY = -(radius + 10);
    }
    return (
      <text
        className="career-network-node-label"
        x={labelX}
        y={labelY}
        textAnchor={anchor}
        dominantBaseline="middle"
        aria-hidden="true"
      >
        {shortLabel(node.name)}
      </text>
    );
  };

  if (loading && nodes.length === 0 && !error) return <CareerLoading rows={9} />;
  if (error && nodes.length === 0) {
    return <CareerError message={error} onRetry={() => setReloadKey((key) => key + 1)} />;
  }

  return (
    <div className="career-network-page">
      <header className="career-page-head">
        <h1>{t('career.network.title')}</h1>
        <p>{t('career.network.description')}</p>
      </header>

      <div className="career-network-toolbar">
        <span className="career-fine">
          {t('career.network.nodesCount', { count: formatCareerCount(nodes.length) })}
          {' · '}
          {t('career.network.edgesCount', { count: formatCareerCount(edges.length) })}
          {networkVersion ? ` · ${t('career.network.version', { version: networkVersion })}` : ''}
        </span>
        <Select
          showSearch
          optionFilterProp="label"
          value={selectedId || undefined}
          options={nodes.map((node) => ({ value: node.id, label: node.name }))}
          placeholder={t('career.network.searchPlaceholder')}
          aria-label={t('career.network.selectLabel')}
          onChange={(value) => setSelectedId(value)}
          popupMatchSelectWidth={360}
          style={{ width: 'min(100%, 330px)' }}
        />
      </div>

      <div className="career-network-grid">
        <section className="career-network-stage career-surface" aria-label={t('career.network.graphLabel')}>
          {selectedNode && geometry && neighbors.length > 0 ? (
            <svg
              className="career-network-svg"
              viewBox={`0 0 ${GRAPH_WIDTH} ${GRAPH_HEIGHT}`}
              role="group"
              aria-label={t('career.network.graphLabel')}
            >
              <ellipse
                className="career-network-orbit"
                cx={FOCUS_X}
                cy={FOCUS_Y}
                rx={ORBIT_X}
                ry={ORBIT_Y}
              />
              {geometry.links.map((edge) => {
                const source = geometry.positioned.get(edge.source);
                const target = geometry.positioned.get(edge.target);
                if (!source || !target) return null;
                const isFocusEdge = edge.source === selectedNode.id || edge.target === selectedNode.id;
                return (
                  <line
                    key={`${edge.source}-${edge.target}`}
                    className={`career-network-edge${isFocusEdge ? ' is-focus' : ''}`}
                    x1={source.x}
                    y1={source.y}
                    x2={target.x}
                    y2={target.y}
                    strokeWidth={1 + Math.max(0, Math.min(1, edge.weight)) * 2.2}
                  />
                );
              })}
              {[...geometry.positioned.values()].map((position) => {
                const isFocus = position.node.id === selectedNode.id;
                const baseClass = `career-network-node${isFocus ? ' is-focus' : ' is-neighbor'}`;
                const content = (
                  <>
                    <circle className="career-network-node-dot" r={position.radius} />
                    {renderNodeLabel(position, isFocus)}
                  </>
                );
                if (isFocus) {
                  return (
                    <g
                      key={position.node.id}
                      className={baseClass}
                      transform={`translate(${position.x} ${position.y})`}
                    >
                      <title>
                        {[
                          position.node.name,
                          t('career.network.postings', {
                            count: formatCareerCount(position.node.posting_count),
                          }),
                          t('career.network.degree', {
                            count: formatCareerCount(position.node.degree),
                          }),
                        ].join('\n')}
                      </title>
                      {content}
                    </g>
                  );
                }
                const similarity = neighbors.find((item) => item.other.id === position.node.id);
                const label = [
                  position.node.name,
                  t('career.network.postings', {
                    count: formatCareerCount(position.node.posting_count),
                  }),
                  t('career.network.related', {
                    score: Math.round((similarity?.edge.weight ?? 0) * 100),
                  }),
                ].join('，');
                return (
                  <g
                    key={position.node.id}
                    className={`${baseClass} career-network-node-link`}
                    transform={`translate(${position.x} ${position.y})`}
                    role="button"
                    tabIndex={0}
                    aria-label={label}
                    onClick={() => focusNode(position.node.id)}
                    onKeyDown={(event) => handleKeyDown(event, position.node.id)}
                  >
                    <title>{label}</title>
                    {content}
                  </g>
                );
              })}
            </svg>
          ) : (
            <div className="career-empty">
              <p>{selectedNode ? t('career.network.noNeighbors') : t('career.network.noData')}</p>
            </div>
          )}
          <p className="career-fine career-network-hint">{t('career.network.clickHint')}</p>
        </section>

        <aside className="career-network-side">
          {selectedNode ? (
            <>
              <section className="career-network-focus career-surface-warm" aria-labelledby="career-network-focus-title">
                <span className="career-fine">{t('career.network.focus')}</span>
                <h2 id="career-network-focus-title">{selectedNode.name}</h2>
                <p className="career-fine">
                  {t('career.network.postings', { count: formatCareerCount(selectedNode.posting_count) })}
                  {' · '}
                  {t('career.network.degree', { count: formatCareerCount(selectedNode.degree) })}
                </p>
                {selectedNode.top_skills.length > 0 ? (
                  <>
                    <span className="career-fine">{t('career.network.topSkills')}</span>
                    <div className="career-chip-row">
                      {selectedNode.top_skills.map((skill) => (
                        <span key={skill.code} className="career-chip">
                          {skill.name} {Math.round(skill.rate * 100)}%
                        </span>
                      ))}
                    </div>
                  </>
                ) : null}
              </section>

              <section className="career-network-neighbors" aria-labelledby="career-network-neighbors-title">
                <div className="career-section-head">
                  <h2 id="career-network-neighbors-title">{t('career.network.neighbors')}</h2>
                </div>
                <p className="career-fine">
                  {t('career.network.neighborsHint', { count: neighbors.length })}
                </p>
                {neighbors.length > 0 ? (
                  <div className="career-network-neighbor-list">
                    {neighbors.map((item) => (
                      <Button
                        key={item.other.id}
                        type="text"
                        className="career-network-neighbor"
                        onClick={() => setSelectedId(item.other.id)}
                      >
                        <span className="career-network-neighbor-copy">
                          <strong>{item.other.name}</strong>
                          <span>
                            {t('career.network.postings', {
                              count: formatCareerCount(item.other.posting_count),
                            })}
                          </span>
                        </span>
                        <span className="career-network-neighbor-score">
                          {t('career.network.related', { score: Math.round(item.edge.weight * 100) })}
                        </span>
                      </Button>
                    ))}
                  </div>
                ) : (
                  <p className="career-muted">{t('career.network.noNeighbors')}</p>
                )}
              </section>
            </>
          ) : (
            <p className="career-muted">{t('career.network.noData')}</p>
          )}
        </aside>
      </div>
    </div>
  );
}
