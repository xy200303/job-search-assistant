import { mpCareerApi, type MpCareerProfile } from '../../api/career';
import { t } from '../../i18n/index';
import { logoutMp } from '../../stores/auth';
import { applyCareerChrome, requireMpAuth, showMpError, showMpSuccess } from '../../utils/career';

interface MpEducationOption {
  value: string;
  label: string;
}

interface MpJobTypeOption {
  value: string;
  label: string;
  selected: boolean;
}

function labels() {
  return {
    title: t('career.profile.title'),
    description: t('career.profile.description'),
    formTitle: t('career.profile.formTitle'),
    education: t('career.profile.education'),
    educationPlaceholder: t('career.education.placeholder'),
    school: t('career.profile.school'),
    schoolPlaceholder: t('career.profile.schoolPlaceholder'),
    major: t('career.profile.major'),
    majorPlaceholder: t('career.profile.majorPlaceholder'),
    graduationYear: t('career.profile.graduationYear'),
    graduationYearPlaceholder: t('career.profile.graduationYearPlaceholder'),
    jobTypes: t('career.profile.jobTypes'),
    jobTypesHint: t('career.profile.jobTypesHint'),
    cities: t('career.profile.cities'),
    citiesInputPlaceholder: t('career.mp.profile.citiesInputPlaceholder'),
    citiesHint: t('career.profile.citiesHint'),
    save: t('career.profile.save'),
    saving: t('career.common.saving'),
    savedShort: t('career.mp.profile.savedShort'),
    loadError: t('career.profile.loadError'),
    saveError: t('career.profile.saveError'),
    validationYear: t('career.profile.validationYear'),
    noteTitle: t('career.profile.noteTitle'),
    noteBody: t('career.profile.noteBody'),
    accountLabel: t('career.mp.profile.accountLabel'),
    logout: t('career.mp.profile.logout'),
    logoutTitle: t('career.mp.profile.logoutTitle'),
    logoutConfirm: t('career.mp.profile.logoutConfirm'),
    logoutConfirmAction: t('career.mp.profile.logoutConfirmAction'),
    cancel: t('career.common.cancel'),
    loading: t('career.common.loading'),
    retry: t('career.common.retry'),
  };
}

function educationOptions(): MpEducationOption[] {
  return [
    { value: '高中', label: t('career.education.highSchool') },
    { value: '中专', label: t('career.education.secondary') },
    { value: '大专', label: t('career.education.associate') },
    { value: '本科', label: t('career.education.bachelor') },
    { value: '硕士', label: t('career.education.master') },
    { value: '博士', label: t('career.education.doctor') },
    { value: '博士后', label: t('career.education.postdoc') },
    { value: '其他', label: t('career.education.other') },
  ];
}

function jobTypeOptions(selected: string[]): MpJobTypeOption[] {
  return [
    { value: '实习', label: t('career.profile.jobType.internship') },
    { value: '校招', label: t('career.profile.jobType.campus') },
    { value: '社招', label: t('career.profile.jobType.social') },
  ].map((option) => ({ ...option, selected: selected.includes(option.value) }));
}

Page({
  data: {
    labels: labels(),
    loading: true,
    error: false,
    saving: false,
    educationOptions: educationOptions() as MpEducationOption[],
    educationLabels: [] as string[],
    educationIndex: 0,
    educationValue: '',
    educationLabel: '',
    school: '',
    major: '',
    graduationYear: '',
    jobTypes: [] as MpJobTypeOption[],
    citiesInput: '',
    targetOccupationId: '',
    revision: 0,
    details: {} as MpCareerProfile['details'],
    authName: '',
    tenantName: '',
  },

  onLoad() {
    applyCareerChrome();
    const initialEducation = educationOptions();
    this.setData({
      educationLabels: initialEducation.map((option) => option.label),
      educationLabel: labels().educationPlaceholder,
      jobTypes: jobTypeOptions([]),
    });
    void this.loadProfile();
  },

  onShow() {
    applyCareerChrome();
  },

  async loadProfile() {
    const auth = requireMpAuth();
    if (!auth) return;
    this.setData({ loading: true, error: false, authName: auth.userName, tenantName: auth.tenantName });
    try {
      const profile = await mpCareerApi.getProfile(auth.token, auth.tenantId);
      this.applyProfile(profile);
    } catch (err) {
      this.setData({ error: true });
      showMpError(err, labels().loadError);
    } finally {
      this.setData({ loading: false });
    }
  },

  applyProfile(profile: MpCareerProfile) {
    const options = educationOptions();
    const educationIndex = options.findIndex((option) => option.value === profile.education);
    this.setData({
      educationOptions: options,
      educationLabels: options.map((option) => option.label),
      educationIndex: educationIndex >= 0 ? educationIndex : 0,
      educationValue: profile.education,
      educationLabel:
        educationIndex >= 0 ? options[educationIndex]?.label ?? labels().educationPlaceholder : labels().educationPlaceholder,
      school: profile.school,
      major: profile.major,
      graduationYear: profile.graduation_year,
      jobTypes: jobTypeOptions(profile.target_job_types),
      citiesInput: profile.preferred_cities.join(', '),
      targetOccupationId: profile.target_occupation_id,
      revision: profile.revision,
      details: profile.details,
    });
  },

  reload() {
    void this.loadProfile();
  },

  onEducationChange(e: WechatMiniprogram.CustomEvent<{ value?: string | number }>) {
    const index = Number(e.detail?.value ?? 0);
    const option = this.data.educationOptions[index];
    if (!option) return;
    this.setData({ educationIndex: index, educationValue: option.value, educationLabel: option.label });
  },

  onSchoolInput(e: WechatMiniprogram.CustomEvent<{ value?: string }>) {
    this.setData({ school: e.detail?.value ?? '' });
  },

  onMajorInput(e: WechatMiniprogram.CustomEvent<{ value?: string }>) {
    this.setData({ major: e.detail?.value ?? '' });
  },

  onGraduationYearInput(e: WechatMiniprogram.CustomEvent<{ value?: string }>) {
    this.setData({ graduationYear: e.detail?.value ?? '' });
  },

  onToggleJobType(e: WechatMiniprogram.TouchEvent) {
    const index = Number(e.currentTarget.dataset.index);
    const jobTypes = this.data.jobTypes.map((item, itemIndex) =>
      itemIndex === index ? { ...item, selected: !item.selected } : item,
    );
    this.setData({ jobTypes });
  },

  onCitiesInput(e: WechatMiniprogram.CustomEvent<{ value?: string }>) {
    this.setData({ citiesInput: e.detail?.value ?? '' });
  },

  async onSave() {
    const auth = requireMpAuth();
    if (!auth || this.data.saving) return;
    const graduationYear = this.data.graduationYear.trim();
    if (graduationYear && !/^(19|20)\d{2}$/.test(graduationYear)) {
      wx.showToast({ title: this.data.labels.validationYear, icon: 'none' });
      return;
    }
    const cities = this.data.citiesInput
      .split(/[,，、]/)
      .map((city) => city.trim())
      .filter((city) => city.length > 0);
    const profile: MpCareerProfile = {
      revision: this.data.revision,
      details: this.data.details,
      education: this.data.educationValue,
      school: this.data.school.trim(),
      major: this.data.major.trim(),
      graduation_year: graduationYear,
      target_job_types: this.data.jobTypes.filter((item) => item.selected).map((item) => item.value),
      preferred_cities: cities,
      target_occupation_id: this.data.targetOccupationId,
    };
    this.setData({ saving: true });
    try {
      const saved = await mpCareerApi.updateProfile(auth.token, auth.tenantId, profile);
      this.applyProfile(saved);
      showMpSuccess(labels().savedShort);
    } catch (err) {
      showMpError(err, labels().saveError);
    } finally {
      this.setData({ saving: false });
    }
  },

  onLogout() {
    const currentLabels = this.data.labels;
    wx.showModal({
      title: currentLabels.logoutTitle,
      content: currentLabels.logoutConfirm,
      confirmText: currentLabels.logoutConfirmAction,
      cancelText: currentLabels.cancel,
      success: (result) => {
        if (!result.confirm) return;
        void logoutMp().finally(() => {
          wx.reLaunch({ url: '/pages/login/index' });
        });
      },
    });
  },
});
