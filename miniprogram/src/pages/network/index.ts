import { mpCareerApi } from '../../api/career';
import { t } from '../../i18n/index';
import { applyCareerChrome, requireMpAuth } from '../../utils/career';
import { getMpAuth } from '../../stores/auth';

type Network = Awaited<ReturnType<typeof mpCareerApi.network>>;

Page({
  data: {
    labels: {
      related: t('career.dialogue.related'), choose: t('career.dialogue.choose'),
      empty: t('career.dialogue.noNetwork'), noRelated: t('career.dialogue.noRelated'),
      hint: t('career.dialogue.networkHint'), loading: t('career.dialogue.busy'),
      error: t('career.dialogue.error'), retry: t('career.dialogue.retry'),
    },
    loading: true, failed: false, version: '', selected: 0,
    names: [] as string[], related: [] as { index: number; name: string }[],
  },
  network: null as Network | null,
  onLoad() {
    applyCareerChrome('career.dialogue.network', false);
    void this.load();
  },
  async load() {
    const auth = requireMpAuth();
    if (!auth) return;
    this.setData({ loading: true, failed: false });
    try {
      const network = await mpCareerApi.network(auth.token, auth.tenantId);
      if (getMpAuth()?.token !== auth.token) return;
      this.network = network;
      this.setData({ names: network.nodes.map((node) => node.name), version: network.version });
      this.selectRole(0);
    } catch {
      this.setData({ failed: true });
    } finally {
      this.setData({ loading: false });
    }
  },
  selectRole(selected: number) {
    const network = this.network;
    if (!network || !network.nodes[selected]) return;
    const id = network.nodes[selected].id;
    const indices = new Map(network.nodes.map((node, index) => [node.id, index]));
    const weights = new Map<number, number>();
    for (const edge of network.edges) {
      if (edge.source !== id && edge.target !== id) continue;
      const index = indices.get(edge.source === id ? edge.target : edge.source);
      if (index !== undefined && index !== selected) weights.set(index, edge.weight);
    }
    const related = Array.from(weights.entries()).sort((left, right) => right[1] - left[1])
      .slice(0, 12).map(([index]) => ({ index, name: network.nodes[index].name }));
    this.setData({ selected, related });
  },
  choose(event: WechatMiniprogram.CustomEvent<{ value: string }>) {
    this.selectRole(Number(event.detail.value));
  },
  follow(event: WechatMiniprogram.TouchEvent) {
    this.selectRole(Number(event.currentTarget.dataset.index));
  },
});
