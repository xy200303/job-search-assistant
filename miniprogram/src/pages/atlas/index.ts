import { mpRequest } from '../../api/client';
import { t } from '../../i18n/index';
import { getMpAuth, getMpTheme } from '../../stores/auth';

interface Role { id: string; name: string; count: number; skills: string[] }
interface Link { occupation_id: string; weight: number }
interface PageData { nodes: Role[]; total: number; version: string }
const endpoint = '/api/v1/career/network?';

Page({
  roles: [] as Role[],
  version: '',
  data: {
    labels: {} as Record<string,string>, dark: false, busy: false, error: false, query: '',
    rows: [] as Role[], current: null as Role | null,
    neighbors: [] as (Role & { left: number; top: number; angle: number; score: string; shared: string })[],
  },
  onLoad() {
    const labels: Record<string,string> = {};
    for (const key of 'title search jobs skills near failure retry loading back emptySearch chooseRole shared'.split(' ')) {
      labels[key] = t('atlas.' + key);
    }
    this.setData({ labels, dark: getMpTheme() === 'dark' });
    wx.setNavigationBarTitle({ title: labels.title });
    void this.load();
  },
  async load() {
    const auth = getMpAuth();
    if (!auth) return wx.redirectTo({url: '/pages/login/index'});
    this.setData({busy: true, error: false});
    try {
      const roles: Role[] = [];
      let version = '';
      for (;;) {
        const page = await mpRequest<PageData>(endpoint + 'offset=' + roles.length + '&version=' + encodeURIComponent(version),
          {token: auth.token, tenantId: auth.tenantId});
        version = page.version;
        roles.push(...page.nodes);
        if (roles.length >= page.total) break;
        if (!page.nodes.length) throw new Error();
      }
      this.roles = roles;
      this.version = version;
      this.back();
    } catch {
      this.setData({error: true});
    } finally {
      this.setData({busy: false});
    }
  },
  back() {
    this.setData({rows: this.roles.slice(0, 30), current: null, query: '', neighbors: []});
  },
  search(event: WechatMiniprogram.Input) {
    const query = event.detail.value;
    const key = query.trim().toLowerCase();
    this.setData({query, current: null, rows: this.roles.filter(role =>
      [role.name, ...role.skills].join(' ').toLowerCase().includes(key)).slice(0, 30)});
  },
  async pick(event: WechatMiniprogram.TouchEvent) {
    const auth = getMpAuth();
    const current = this.roles.find(role => role.id === event.currentTarget.dataset.id);
    if (!current || !auth || this.data.busy) return;
    this.setData({busy: true, error: false, neighbors: [], current});
    try {
      const result = await mpRequest<{neighbors: Link[]}>(endpoint + 'version=' + encodeURIComponent(this.version) +
        '&id=' + encodeURIComponent(current.id), {token: auth.token, tenantId: auth.tenantId});
      const neighbors = result.neighbors.map((link,index) => {
        const role = this.roles.find(item => item.id === link.occupation_id)!;
        const angle = 360 * index / result.neighbors.length - 90;
        return {...role, angle, left: 50 + 35 * Math.cos(angle * Math.PI / 180),
          top: 50 + 35 * Math.sin(angle * Math.PI / 180), score: (100 * link.weight).toFixed(1) + '%',
          shared: role.skills.filter(skill => current.skills.includes(skill)).join(' / ')};
      });
      this.setData({neighbors});
    } catch {
      this.setData({error: true});
    } finally {
      this.setData({busy: false});
    }
  },
});
