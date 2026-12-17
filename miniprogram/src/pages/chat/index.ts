import { mpStreamResponses, previewOrForwardDossier } from '../../api/client';
import type { MpPendingCard } from '../../components/action-queue/index';
import { t } from '../../i18n/index';
import { getMpAuth, getMpTheme } from '../../stores/auth';

interface MpTurn {
  id: string;
  role: 'user' | 'assistant';
  markdown: string;
  toolSummary?: string;
  file?: {
    name: string;
    signedPath: string;
  };
}

let deltaBuffer = '';
let batchTimer: number | null = null;

Page({
  data: {
    themeClass: '',
    drawerVisible: false,
    inputValue: '',
    isStreaming: false,
    isRecording: false,
    pcOnlineLabel: t('chat.pcOnline'),
    heroTitle: t('chat.heroTitle'),
    inputPlaceholder: t('chat.inputPlaceholder'),
    disclaimer: t('app.disclaimer'),
    navLabels: {
      newChat: t('nav.newChat'),
      assistant: t('nav.assistant'),
      connectors: t('nav.connectors'),
      scheduler: t('nav.scheduler'),
      dossier: t('nav.dossier'),
      settings: t('nav.settings'),
    },
    pendingQueue: [] as MpPendingCard[],
    turns: [] as MpTurn[],
  },

  onShow() {
    this.setData({
      themeClass: getMpTheme() === 'dark' ? 'theme-dark' : '',
    });
  },

  onOpenDrawer() {
    this.setData({ drawerVisible: true });
  },

  onCloseDrawer() {
    this.setData({ drawerVisible: false });
  },

  onNewChat() {
    this.setData({
      drawerVisible: false,
      turns: [],
      pendingQueue: [],
    });
  },

  onNavPage(e: WechatMiniprogram.TouchEvent) {
    const target = String(e.currentTarget.dataset.url ?? '');
    this.setData({ drawerVisible: false });
    if (target) {
      wx.navigateTo({ url: target });
    }
  },

  onInputChange(e: WechatMiniprogram.CustomEvent<{ value?: string }>) {
    const val = e.detail?.value ?? '';
    this.setData({ inputValue: val });
  },

  onResolveAction(e: WechatMiniprogram.CustomEvent<{ id: string; choice: string }>) {
    const { id } = e.detail;
    const next = this.data.pendingQueue.filter((it) => it.id !== id);
    this.setData({ pendingQueue: next });
  },

  onStartRecord() {
    const rec = wx.getRecorderManager();
    this.setData({ isRecording: true });
    rec.onStop(() => {
      this.setData({ isRecording: false });
    });
    rec.start({ format: 'PCM', sampleRate: 16000, numberOfChannels: 1 });
  },

  onStopRecord() {
    if (this.data.isRecording) {
      wx.getRecorderManager().stop();
    }
  },

  onPreviewFile(e: WechatMiniprogram.TouchEvent) {
    const path = String(e.currentTarget.dataset.path ?? '');
    const name = String(e.currentTarget.dataset.name ?? 'report.pdf');
    previewOrForwardDossier(path, name, 'preview');
  },

  onForwardFile(e: WechatMiniprogram.TouchEvent) {
    const path = String(e.currentTarget.dataset.path ?? '');
    const name = String(e.currentTarget.dataset.name ?? 'report.pdf');
    previewOrForwardDossier(path, name, 'forward');
  },

  async onSendPrompt(e?: WechatMiniprogram.CustomEvent<{ value?: string }>) {
    const raw = (e?.detail?.value ?? this.data.inputValue).trim();
    if (!raw || this.data.isStreaming) return;

    const auth = getMpAuth();
    if (!auth) {
      wx.navigateTo({ url: '/pages/login/index' });
      return;
    }

    const userIdx = this.data.turns.length;
    const aiIdx = userIdx + 1;
    const userTurn: MpTurn = { id: `u_${Date.now()}`, role: 'user', markdown: raw };
    const aiTurn: MpTurn = { id: `a_${Date.now()}`, role: 'assistant', markdown: '' };

    this.setData({
      inputValue: '',
      isStreaming: true,
      [`turns[${userIdx}]`]: userTurn,
      [`turns[${aiIdx}]`]: aiTurn,
    });

    let fullText = '';
    const flushPathSetData = () => {
      batchTimer = null;
      if (!deltaBuffer) return;
      fullText += deltaBuffer;
      deltaBuffer = '';
      // Path-scoped setData strictly avoids serializing the entire turns array per frame
      this.setData({
        [`turns[${aiIdx}].markdown`]: fullText,
      });
    };

    mpStreamResponses(
      auth.token,
      { input: raw, locale: 'zh-CN' },
      (delta) => {
        deltaBuffer += delta;
        if (batchTimer === null) {
          batchTimer = setTimeout(flushPathSetData, 40) as unknown as number;
        }
      },
      () => {
        if (batchTimer !== null) {
          clearTimeout(batchTimer);
          flushPathSetData();
        }
        this.setData({ isStreaming: false });
      },
      (errMsg) => {
        if (batchTimer !== null) {
          clearTimeout(batchTimer);
          batchTimer = null;
        }
        deltaBuffer = '';
        this.setData({
          isStreaming: false,
          [`turns[${aiIdx}].markdown`]: fullText || errMsg,
        });
      },
    );
  },
});
