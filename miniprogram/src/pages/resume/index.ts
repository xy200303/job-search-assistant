import { mpCareerApi, type MpCareerResume, type MpResumeSkill } from '../../api/career';
import { t } from '../../i18n/index';
import { applyCareerChrome, consumeResumePicker, requireMpAuth, showMpError, showMpSuccess } from '../../utils/career';

interface MpSkillView {
  code: string;
  name: string;
  confirmed: boolean;
}

interface MpSectionView {
  key: string;
  title: string;
  text: string;
}

interface MpResumeView {
  fileName: string;
  versionLabel: string;
  savedAt: string;
  isCurrent: boolean;
  skills: MpSkillView[];
  warnings: string[];
  sections: MpSectionView[];
  rawText: string;
}

interface MpVersionOption {
  id: string;
  versionLabel: string;
  isCurrent: boolean;
}

const SECTION_ORDER = [
  'education',
  'experience',
  'projects',
  'skills',
  'certifications',
  'summary',
  'header',
  'other',
];
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const ACCEPTED_EXTENSIONS = (['pdf', 'docx', 'txt', 'md'] as const);

function labels() {
  return {
    title: t('career.resume.title'),
    description: t('career.resume.description'),
    chooseFromChat: t('career.mp.resume.chooseFromChat'),
    uploadHint: t('career.resume.uploadHint'),
    pasteTitle: t('career.mp.resume.pasteTitle'),
    pastePlaceholder: t('career.mp.resume.pastePlaceholder'),
    parseText: t('career.resume.parseText'),
    parsing: t('career.resume.parsing'),
    pasteEmpty: t('career.mp.resume.pasteEmpty'),
    fileTooLarge: t('career.mp.resume.fileTooLarge'),
    unsupportedFile: t('career.mp.resume.unsupportedFile'),
    noResumeTitle: t('career.resume.noResumeTitle'),
    noResumeDesc: t('career.resume.noResumeDesc'),
    skillsTitle: t('career.resume.skillsTitle'),
    skillsHint: t('career.resume.skillsHint'),
    skillsEmpty: t('career.resume.skillsEmpty'),
    confirmSkills: t('career.resume.confirmSkills'),
    confirmSuccess: t('career.resume.confirmSuccess'),
    confirmed: t('career.resume.confirmed'),
    warningsTitle: t('career.resume.warningsTitle'),
    sectionsTitle: t('career.resume.sectionsTitle'),
    noSections: t('career.resume.noSections'),
    viewText: t('career.resume.viewText'),
    hideText: t('career.mp.resume.hideText'),
    loading: t('career.common.loading'),
    retry: t('career.common.retry'),
    loadError: t('career.mp.resume.loadError'),
    uploadError: t('career.resume.uploadError'),
    uploadSuccess: t('career.resume.uploadSuccess'),
    parsedTag: t('career.resume.parsedTag'),
    currentTag: t('career.resume.currentTag'),
    historyTag: t('career.resume.historyTag'),
    historyHint: t('career.resume.historyHint'),
    versionsLabel: t('career.resume.versionsLabel'),
    setCurrent: t('career.resume.setCurrent'),
    activateSuccess: t('career.resume.activateSuccess'),
    activateErrorTitle: t('career.resume.activateErrorTitle'),
    deleteResume: t('career.resume.deleteResume'),
    deleteConfirmTitle: t('career.resume.deleteConfirmTitle'),
    deleteConfirmDesc: t('career.resume.deleteConfirmDesc'),
    deleteConfirmOk: t('career.resume.deleteConfirmOk'),
    deleteSuccess: t('career.resume.deleteSuccess'),
    deleteErrorTitle: t('career.resume.deleteErrorTitle'),
    deleteFileCleanupWarning: t('career.resume.deleteFileCleanupWarning'),
    exportWord: t('career.resume.exportWord'),
    exporting: t('career.resume.exporting'),
    exportErrorTitle: t('career.resume.exportErrorTitle'),
    cancel: t('career.common.cancel'),
  };
}

function buildResumeView(resume: MpCareerResume): MpResumeView {
  const sections = resume.structured.sections ?? {};
  const sectionViews: MpSectionView[] = SECTION_ORDER.filter((key) => Boolean(sections[key])).map(
    (key) => ({
      key,
      title: t(`career.resume.sections.${key}`),
      text: sections[key] ?? '',
    }),
  );
  return {
    fileName: resume.file_name,
    versionLabel: t('career.resume.versionLabel', { version: resume.version_no }),
    savedAt: t('career.resume.savedAt', { date: resume.updated_at.slice(0, 10) }),
    isCurrent: resume.is_current,
    skills: resume.skills.map((skill: MpResumeSkill) => ({
      code: skill.code,
      name: skill.name,
      confirmed: skill.confirmed,
    })),
    warnings: resume.warnings,
    sections: sectionViews,
    rawText: resume.text,
  };
}

Page({
  data: {
    labels: labels(),
    loading: true,
    error: false,
    uploading: false,
    confirming: false,
    deleting: false,
    exporting: false,
    activating: false,
    uploadError: '',
    hasResume: false,
    resume: null as MpResumeView | null,
    rawResume: null as MpCareerResume | null,
    unconfirmedCount: 0,
    showPaste: false,
    pasteText: '',
    showFullText: false,
    versions: [] as MpVersionOption[],
    versionLabels: [] as string[],
    versionIndex: 0,
  },

  onLoad() {
    applyCareerChrome();
    void this.loadResume();
  },

  onShow() {
    applyCareerChrome();
    if (consumeResumePicker()) this.onChooseFile();
  },

  async loadResume() {
    const auth = requireMpAuth();
    if (!auth) return;
    this.setData({ loading: true, error: false });
    try {
      const list = await mpCareerApi.listResumes(auth.token, auth.tenantId);
      const current = list.find((resume) => resume.is_current) ?? list[0] ?? null;
      const versions: MpVersionOption[] = list.map((resume) => ({
        id: resume.id,
        versionLabel: t('career.resume.versionLabel', { version: resume.version_no }),
        isCurrent: resume.is_current,
      }));
      const versionLabels = versions.map((version) => version.versionLabel);
      if (!current) {
        this.setData({
          hasResume: false,
          resume: null,
          rawResume: null,
          unconfirmedCount: 0,
          versions,
          versionLabels,
          versionIndex: 0,
        });
        return;
      }
      const versionIndex = Math.max(
        0,
        versions.findIndex((version) => version.id === current.id),
      );
      this.setData({ versions, versionLabels, versionIndex });
      const detail = await mpCareerApi.getResume(auth.token, auth.tenantId, current.id);
      this.applyResume(detail);
    } catch (err) {
      this.setData({ error: true });
      showMpError(err, labels().loadError);
    } finally {
      this.setData({ loading: false });
    }
  },

  applyResume(detail: MpCareerResume) {
    this.setData({
      hasResume: true,
      rawResume: detail,
      resume: buildResumeView(detail),
      unconfirmedCount: detail.skills.filter((skill) => !skill.confirmed).length,
      uploadError: '',
    });
  },

  reload() {
    void this.loadResume();
  },

  async selectVersion(index: number) {
    const option = this.data.versions[index];
    if (!option) return;
    const auth = requireMpAuth();
    if (!auth) return;
    this.setData({ loading: true, error: false, versionIndex: index, uploadError: '' });
    try {
      const detail = await mpCareerApi.getResume(auth.token, auth.tenantId, option.id);
      this.applyResume(detail);
    } catch (err) {
      this.setData({ error: true });
      showMpError(err, labels().loadError);
    } finally {
      this.setData({ loading: false });
    }
  },

  onVersionChange(e: WechatMiniprogram.PickerChange) {
    const index = Number(e.detail.value ?? 0);
    if (!Number.isFinite(index) || index === this.data.versionIndex) return;
    void this.selectVersion(index);
  },

  async onActivateVersion() {
    const auth = requireMpAuth();
    const raw = this.data.rawResume;
    if (!auth || !raw || raw.is_current || this.data.activating) return;
    this.setData({ activating: true, uploadError: '' });
    try {
      await mpCareerApi.activateResume(auth.token, auth.tenantId, raw.id);
      await this.loadResume();
      showMpSuccess(labels().activateSuccess);
    } catch (err) {
      showMpError(err, labels().activateErrorTitle);
    } finally {
      this.setData({ activating: false });
    }
  },

  onTogglePaste() {
    this.setData({ showPaste: !this.data.showPaste, uploadError: '' });
  },

  onPasteInput(e: WechatMiniprogram.CustomEvent<{ value?: string }>) {
    this.setData({ pasteText: e.detail?.value ?? '' });
  },

  onChooseFile() {
    if (this.data.uploading) return;
    const auth = requireMpAuth();
    if (!auth) return;
    wx.chooseMessageFile({
      count: 1,
      type: 'file',
      extension: [...ACCEPTED_EXTENSIONS],
      success: (result) => {
        const file = result.tempFiles[0];
        if (!file) return;
        if (file.size > MAX_FILE_BYTES) {
          wx.showToast({ title: labels().fileTooLarge, icon: 'none' });
          return;
        }
        const lowerName = file.name.toLowerCase();
        if (!ACCEPTED_EXTENSIONS.some((extension) => lowerName.endsWith(`.${extension}`))) {
          wx.showToast({ title: labels().unsupportedFile, icon: 'none' });
          return;
        }
        void this.uploadFile(file.path);
      },
    });
  },

  async uploadFile(filePath: string) {
    const auth = requireMpAuth();
    if (!auth) return;
    this.setData({ uploading: true, uploadError: '' });
    try {
      await mpCareerApi.uploadResumeFile(auth.token, auth.tenantId, filePath);
      await this.loadResume();
      this.setData({ showPaste: false, pasteText: '', showFullText: false });
      showMpSuccess(labels().uploadSuccess);
    } catch (err) {
      const message = err instanceof Error ? err.message : labels().uploadError;
      this.setData({ uploadError: message });
      showMpError(err, labels().uploadError);
    } finally {
      this.setData({ uploading: false });
    }
  },

  async onParseText() {
    const auth = requireMpAuth();
    if (!auth) return;
    const text = this.data.pasteText.trim();
    if (!text) {
      wx.showToast({ title: labels().pasteEmpty, icon: 'none' });
      return;
    }
    this.setData({ uploading: true, uploadError: '' });
    try {
      await mpCareerApi.uploadResumeText(auth.token, auth.tenantId, text);
      await this.loadResume();
      this.setData({ showPaste: false, pasteText: '', showFullText: false });
      showMpSuccess(labels().uploadSuccess);
    } catch (err) {
      const message = err instanceof Error ? err.message : labels().uploadError;
      this.setData({ uploadError: message });
      showMpError(err, labels().uploadError);
    } finally {
      this.setData({ uploading: false });
    }
  },

  async onConfirmSkills() {
    const auth = requireMpAuth();
    const raw = this.data.rawResume;
    if (!auth || !raw || !raw.is_current || raw.skills.length === 0 || this.data.confirming) return;
    this.setData({ confirming: true });
    try {
      const detail = await mpCareerApi.updateResumeSkills(
        auth.token,
        auth.tenantId,
        raw.id,
        raw.skills.map((skill) => ({ code: skill.code, confirmed: true })),
      );
      this.applyResume(detail);
      showMpSuccess(labels().confirmSuccess);
    } catch (err) {
      showMpError(err, labels().loadError);
    } finally {
      this.setData({ confirming: false });
    }
  },

  onDeleteResume() {
    const raw = this.data.rawResume;
    if (!raw || this.data.deleting) return;
    const currentLabels = labels();
    wx.showModal({
      title: currentLabels.deleteConfirmTitle,
      content: currentLabels.deleteConfirmDesc,
      confirmText: currentLabels.deleteConfirmOk,
      cancelText: currentLabels.cancel,
      success: (result) => {
        if (result.confirm) void this.deleteResume();
      },
    });
  },

  async deleteResume() {
    const auth = requireMpAuth();
    const raw = this.data.rawResume;
    if (!auth || !raw || this.data.deleting) return;
    this.setData({ deleting: true, uploadError: '' });
    try {
      const result = await mpCareerApi.deleteResume(auth.token, auth.tenantId, raw.id);
      this.setData({
        hasResume: false,
        resume: null,
        rawResume: null,
        unconfirmedCount: 0,
        showFullText: false,
        versions: [],
        versionLabels: [],
        versionIndex: 0,
      });
      if (result.file_cleanup_failed) {
        const warning = t('career.resume.deleteFileCleanupWarning', {
          count: result.file_cleanup_failed,
        });
        this.setData({ uploadError: warning });
        wx.showToast({ title: warning, icon: 'none', duration: 3200 });
      } else {
        showMpSuccess(labels().deleteSuccess);
      }
    } catch (err) {
      showMpError(err, labels().deleteErrorTitle);
    } finally {
      this.setData({ deleting: false });
    }
  },

  async onExportResume() {
    const auth = requireMpAuth();
    const raw = this.data.rawResume;
    if (!auth || !raw || this.data.exporting) return;
    this.setData({ exporting: true, uploadError: '' });
    try {
      const filePath = await mpCareerApi.exportResumeDocx(auth.token, auth.tenantId, raw.id);
      wx.openDocument({
        filePath,
        fileType: 'docx',
        showMenu: true,
        fail: () => showMpError(new Error(labels().exportErrorTitle), labels().exportErrorTitle),
      });
    } catch (err) {
      showMpError(err, labels().exportErrorTitle);
    } finally {
      this.setData({ exporting: false });
    }
  },

  onToggleFullText() {
    this.setData({ showFullText: !this.data.showFullText });
  },
});
