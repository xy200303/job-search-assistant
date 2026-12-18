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
  photo?: string;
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
    photo: '',
    preview: '',
    undoPhoto: '',
    photoChanged: false,
    enhancing: false,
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
    for (const key of 'photo pick replacePhoto beautify photoTip photoInvalid photoFailed consent start before after usePhoto keepPhoto photoBusy undoPhoto later'.split(' ')) labels[key] = t('resume.' + key);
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
      const photo = current?.photo ?? '';
      if (current) delete current.photo;
      this.setData({ photo, preview: '', undoPhoto: '', photoChanged: false });
      this.setData({ editing: true, current, title: current?.title ?? '', content,
        skills: content.skills.join('\n'), awards: content.awards.join('\n'), dirty: false });
      wx.pageScrollTo({ scrollTop: 0, duration: 0 });
    } catch (err) {
      this.setData({ error: err instanceof Error ? err.message : t('resume.failure') });
    } finally {
      this.setData({ busy: false });
    }
  },

  selectPhoto(photo: string, undoPhoto = '') {
    this.setData({ photo, preview: '', undoPhoto, dirty: true, photoChanged: true, error: '' });
  },

  onPickPhoto() {
    if (this.data.busy) return;
    const invalid = () => wx.showToast({ title: t('resume.photoInvalid'), icon: 'none' });
    wx.chooseMessageFile({
      count: 1, type: 'image',
      success: ({ tempFiles }) => {
        const file = tempFiles[0];
        if (!file || file.size > 5 * 1024 * 1024) return invalid();
        this.setData({ busy: true });
        wx.getFileSystemManager().readFile({
          filePath: file.path, encoding: 'base64',
          success: ({ data }) => {
            const encoded = String(data);
            const type = encoded.startsWith('/9j/') ? 'jpeg' : encoded.startsWith('iVBOR') ? 'png' : '';
            if (!type) return invalid();
            this.localPhoto = 'data:image/' + type + ';base64,' + encoded;
            this.selectPhoto(file.path);
          },
          fail: invalid,
          complete: () => this.setData({ busy: false }),
        });
      },
    });
  },

  localPhoto: '',

  photoData() {
    const photo = this.data.photo;
    return photo && !photo.startsWith('data:') ? this.localPhoto : photo;
  },

  onRemovePhoto() { if (!this.data.busy) this.selectPhoto(''); },
  onUndoPhoto() { if (!this.data.busy) this.selectPhoto(this.data.undoPhoto); },
  onUsePhoto() { this.selectPhoto(this.data.preview, this.data.undoPhoto || this.data.photo); },
  onKeepPhoto() { this.setData({ preview: '' }); },

  onEnhance() {
    if (this.data.busy || !this.data.photo) return;
    wx.showModal({
      title: t('resume.beautify'), content: t('resume.consent'), confirmText: t('resume.start'),
      cancelText: t('resume.later'), success: async result => {
        const auth = getMpAuth();
        if (!result.confirm || !auth || this.data.busy) return;
        this.setData({ busy: true, enhancing: true });
        try {
          const preview = await mpRequest<{ photo: string }>(endpoint + '/photo/enhance', {
            token: auth.token, tenantId: auth.tenantId, method: 'POST',
            data: { photo: this.photoData(), consent: true, client: 'miniprogram' },
          });
          this.setData({ preview: preview.photo });
        } catch (err) {
          wx.showToast({ title: err instanceof Error ? err.message : t('resume.photoFailed'), icon: 'none' });
        } finally {
          this.setData({ busy: false, enhancing: false });
        }
      },
    });
  },

  onFile() {
    const item = this.data.current;
    if (item?.original_url) previewOrForwardDossier(item.original_url, item.original_name, 'preview');
  },

  onChange(event: WechatMiniprogram.CustomEvent<{ value: string }>) {
    this.setData({ [event.currentTarget.dataset.path]: event.detail.value, dirty: true });
  },

  onEntry(event: Tap) {
    if (this.data.busy) return;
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
          ...(this.data.photoChanged ? { photo: this.photoData() } : {}),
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
