import { mpRequest, previewOrForwardDossier } from '../../api/client';
import { t } from '../../i18n/index';
import { getMpAuth, getMpTheme } from '../../stores/auth';

export interface ResumeEntry {
  organization: string;
  role: string;
  period: string;
  description: string;
}

export interface ResumeContent {
  name: string;
  target: string;
  city: string;
  phone: string;
  email: string;
  summary: string;
  education: ResumeEntry[];
  experience: ResumeEntry[];
  projects: ResumeEntry[];
  skills: string[];
  awards: string[];
}

export interface ResumeRow {
  id: string;
  title: string;
  revision: number;
  draft: boolean;
  updated_at: string;
  target: string;
  original_name: string;
}

export interface PersonalResume extends ResumeRow {
  content: ResumeContent;
  original_file_id: string;
  original_url?: string;
}

const endpoint = '/api/v1/resumes';
const sections = [
  { key: 'education', org: 'school', role: 'degree' },
  { key: 'experience', org: 'company', role: 'job' },
  { key: 'projects', org: 'project', role: 'role' },
] as const;
type Section = typeof sections[number]['key'];
type Tap = WechatMiniprogram.TouchEvent;
const lines = (value: string) => value.split('\n').map(line => line.trim()).filter(Boolean);
const blank = (): ResumeContent => ({
  name: '', target: '', city: '', phone: '', email: '', summary: '',
  skills: [], awards: [], education: [], experience: [], projects: [],
});

Page({
  data: {
    labels: {} as Record<string, string>,
    dark: false,
    fields: ['target', 'name', 'city', 'phone', 'email'],
    sections,
    rows: [] as ResumeRow[],
    busy: false,
    error: '',
    more: false,
    editing: false,
    dirty: false,
    current: null as PersonalResume | null,
    title: '',
    content: blank(),
    skills: '',
    awards: '',
  },

  onLoad() {
    const labels: Record<string, string> = {};
    for (const key of 'home create edit empty draft confirmed review save confirm saved back title required target name city phone email summary education experience projects school degree company job project role period description skills awards lines add remove file more retry discard leave cancel loading failure stale invalid missing'.split(' ')) {
      labels[key] = t('resume.' + key);
    }
    this.setData({ labels, dark: getMpTheme() === 'dark' });
    wx.setNavigationBarTitle({ title: labels.home });
    void this.load();
  },

  async load(append = false) {
    const auth = getMpAuth();
    if (!auth) return wx.redirectTo({ url: '/pages/login/index' });
    this.setData({ busy: true, error: '' });
    try {
      const rows = append ? this.data.rows : [];
      const items = await mpRequest<ResumeRow[]>(endpoint + '?offset=' + rows.length, { token: auth.token, tenantId: auth.tenantId });
      this.setData({ rows: rows.concat(items), more: items.length === 20 });
    } catch (err) {
      this.setData({ error: err instanceof Error ? err.message : t('resume.failure') });
    } finally {
      this.setData({ busy: false });
    }
  },

  onMore() {
    if (!this.data.busy) void this.load(!this.data.error);
  },

  async onOpen(event: Tap) {
    const auth = getMpAuth();
    if (!auth || this.data.busy) return;
    const id = event.currentTarget.dataset.id;
    this.setData({ busy: true, error: '' });
    try {
      const current = id ? await mpRequest<PersonalResume>(endpoint + '/' + id, { token: auth.token, tenantId: auth.tenantId }) : null;
      const content = current?.content ?? blank();
      this.setData({ editing: true, current, title: current?.title ?? '', content,
        skills: content.skills.join('\n'), awards: content.awards.join('\n'), dirty: false });
      wx.pageScrollTo({ scrollTop: 0, duration: 0 });
    } catch (err) {
      this.setData({ error: err instanceof Error ? err.message : t('resume.failure') });
    } finally {
      this.setData({ busy: false });
    }
  },

  onFile() {
    const item = this.data.current;
    if (item?.original_url) previewOrForwardDossier(item.original_url, item.original_name, 'preview');
  },

  onChange(event: WechatMiniprogram.CustomEvent<{ value: string }>) {
    this.setData({ [event.currentTarget.dataset.path]: event.detail.value, dirty: true });
  },

  onEntry(event: Tap) {
    const { section, index } = event.currentTarget.dataset;
    const entries = this.data.content[section as Section].slice();
    if (index === undefined) entries.push({ organization: '', role: '', period: '', description: '' });
    else entries.splice(Number(index), 1);
    this.setData({ ['content.' + section]: entries, dirty: true });
  },

  onBack() {
    if (this.data.busy) return;
    const back = () => {
      this.setData({ editing: false, dirty: false, current: null, error: '' });
      wx.pageScrollTo({ scrollTop: 0, duration: 0 });
    };
    if (!this.data.dirty) return back();
    wx.showModal({ title: t('resume.discard'), confirmText: t('resume.leave'), cancelText: t('resume.cancel'),
      success: result => { if (result.confirm) back(); } });
  },

  async onSave() {
    const auth = getMpAuth();
    if (!auth || this.data.busy) return;
    const { current, title, content, skills, awards } = this.data;
    if (!title.trim()) return this.setData({ error: t('resume.required') });
    this.setData({ busy: true, error: '' });
    try {
      await mpRequest<PersonalResume>(current ? endpoint + '/' + current.id : endpoint, {
        token: auth.token, tenantId: auth.tenantId, method: current ? 'PUT' : 'POST',
        data: { title: title.trim(), revision: current?.revision ?? 0, original_file_id: current?.original_file_id ?? '',
          content: { ...content, skills: lines(skills), awards: lines(awards) } },
      });
      this.setData({ editing: false, current: null, dirty: false, rows: [], more: false });
      wx.showToast({ title: t('resume.saved') });
      wx.pageScrollTo({ scrollTop: 0, duration: 0 });
      await this.load();
    } catch (err) {
      this.setData({ error: err instanceof Error ? err.message : t('resume.failure') });
    } finally {
      this.setData({ busy: false });
    }
  },
});
