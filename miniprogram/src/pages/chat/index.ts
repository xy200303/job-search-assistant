import { mpRequest, uploadAttachment, type SandboxFile, mpStreamResponses, previewOrForwardDossier } from '../../api/client';
import type { MpPendingCard } from '../../components/action-queue/index';
import { t } from '../../i18n/index';
import { getMpAuth, getMpTheme } from '../../stores/auth';

interface MpTurn {
  id: string;
  role: 'user' | 'assistant';
  markdown: string;
  toolSummary?: string;
  files?: {
    name: string;
    signedPath: string;
  }[];
}

interface HistorySession {
  id: string;
  title: string;
  pinned: boolean;
  messages: Array<{
    id: string;
    role: MpTurn['role'];
    items: Array<{
      type: string;
      text?: string;
      files?: Array<{ name: string; signed_url?: string }>;
    }>;
  }>;
}

function historyTurns(session: HistorySession): MpTurn[] {
  return session.messages.map(({ id, role, items }) => ({
    id, role,
    markdown: items.flatMap(item => {
      if (item.type === 'input_text' || item.type === 'output_text') return [item.text || ''];
      if (item.type === 'attachments') return (item.files || []).map(file => file.name);
      return [];
    }).join('\n'),
    files: items.flatMap(item => item.type === 'deliverables'
      ? (item.files || []).flatMap(file => file.signed_url ? [{name: file.name, signedPath: file.signed_url}] : [])
      : []),
  }));
}

let deltaBuffer = '';
let batchTimer: number | null = null;

Page({
  sessions: [] as HistorySession[],
  data: {
    history: [] as Array<{id: string; title: string; pinned: boolean}>,
    historyTitle: t('chat.historyTitle'),
    historyStatus: '',
    actions: [
      {label: t('chat.analyzeJob'), prompt: t('chat.analyzeJobPrompt')},
      {label: t('chat.prompt1Title'), prompt: t('chat.prompt1Desc')},
      {label: t('chat.improveResume'), prompt: t('chat.improveResumePrompt')},
      {label: t('chat.exploreCareers'), prompt: t('chat.prompt3Desc'), atlas: true},
      {label: t('chat.prompt4Title'), prompt: t('chat.prompt4Desc')},
    ],
    themeClass: '',
    drawerVisible: false,
    sessionId: '',
    attachment: null as SandboxFile | null,
    uploading: false,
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
      scheduler: t('nav.scheduler'),
      settings: t('nav.settings'),
      resumes: t('resume.home'),
    },
    pendingQueue: [] as MpPendingCard[],
    turns: [] as MpTurn[],
  },

  onShow() {
    this.setData({
      themeClass: getMpTheme() === 'dark' ? 'theme-dark' : '',
    });
  },

  async onOpenDrawer() {
    const auth = getMpAuth();
    this.sessions = [];
    this.setData({ drawerVisible: true, history: [], historyStatus: auth ? '…' : '' });
    if (!auth) return;
    try {
      const sessions = await mpRequest<HistorySession[]>('/api/v1/sessions', {token: auth.token, tenantId: auth.tenantId});
      if (getMpAuth()?.token !== auth.token || !this.data.drawerVisible) return;
      this.sessions = sessions;
      this.setData({
        history: sessions.map(({id, title, pinned}) => ({id, title, pinned})),
        historyStatus: sessions.length ? '' : t('chat.emptyFolderSessions'),
      });
    } catch {
      this.setData({historyStatus: t('err.network')});
    }
  },

  onOpenSession(event: WechatMiniprogram.TouchEvent) {
    if (this.data.isStreaming || this.data.uploading) return;
    const session = this.sessions.find(item => item.id === event.currentTarget.dataset.id);
    if (!session) return;
    this.setData({
      drawerVisible: false, sessionId: session.id, turns: historyTurns(session),
      pendingQueue: [], inputValue: '', attachment: null,
    });
  },

  onScenario(event: WechatMiniprogram.TouchEvent) {
    if (this.data.isStreaming || this.data.uploading) return;
    const action = this.data.actions[Number(event.currentTarget.dataset.index)];
    if (!action) return;
    if (action.atlas) {
      this.setData({ drawerVisible: false });
      return wx.navigateTo({ url: '/pages/atlas/index' });
    }
    const value = this.data.inputValue;
    const last = this.data.actions.find(item => value === item.prompt || value.startsWith(item.prompt + '\n'));
    const draft = last ? value.slice(last.prompt.length).trimStart() : value;
    this.setData({
      drawerVisible: false, sessionId: '', turns: [], pendingQueue: [],
      inputValue: [action.prompt, draft].filter(Boolean).join('\n'),
    });
  },

  onCloseDrawer() {
    this.setData({ drawerVisible: false });
  },

  onNewChat() {
    if (this.data.isStreaming || this.data.uploading) return;
    this.setData({
      drawerVisible: false,
      sessionId: '', attachment: null, inputValue: '', turns: [],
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

  async onResolveAction(e: WechatMiniprogram.CustomEvent<{ id: string; choice: string }>) {
    const auth = getMpAuth();
    const { id, choice } = e.detail;
    const card = this.data.pendingQueue.find(item => item.id === id);
    if (!auth || !card) return;
    const { kind, actionId } = card;
    const next = this.data.pendingQueue.filter(item => item.id !== id);
    const answers = { ...card.answers, [card.questionId || '']: choice };
    if (kind === 'ask' && choice !== 'skip' && next.some(item => item.actionId === actionId)) {
      this.setData({pendingQueue: next.map(item => item.actionId === actionId ? {...item, answers} : item)});
      return;
    }
    try {
      await mpRequest('/api/v1/sessions/' + encodeURIComponent(this.data.sessionId) + '/actions/' + encodeURIComponent(actionId) + '/resolve', {
        method:'POST', token:auth.token,
        data:kind === 'ask' ? {kind, answers, cancelled:choice === 'skip'} :
          {kind, decision:choice === 'reject' ? 'rejected' : 'approved', remember:choice === 'approve_session'},
      });
      this.setData({pendingQueue: this.data.pendingQueue.filter(item => item.actionId !== actionId)});
    } catch { wx.showToast({title:t('err.network'),icon:'none'}); }
  },

  onAttach() {
    if (this.data.uploading || this.data.isStreaming) return;
    if (this.data.attachment) { this.setData({attachment:null}); return; }
    const auth = getMpAuth();
    if (!auth) { wx.navigateTo({ url: '/pages/login/index' }); return; }
    wx.showActionSheet({
      itemList:[t('chat.uploadLocalFiles'),t('chat.uploadResume')],
      success: ({tapIndex}) => wx.chooseMessageFile({
        count:1, type:'file',
        success: async ({tempFiles}) => {
          this.setData({uploading:true});
          try {
            const attachment = await uploadAttachment(auth.token,tempFiles[0].path);
            this.setData({attachment, inputValue:this.data.inputValue || (tapIndex === 1 ? t('chat.resumePrompt') : '')});
          } catch (err) { wx.showToast({title:err instanceof Error ? err.message : t('err.network'),icon:'none'}); }
          finally { this.setData({uploading:false}); }
        },
      }),
    });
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
    if (!raw || this.data.isStreaming || this.data.uploading) return;

    const auth = getMpAuth();
    if (!auth) {
      wx.navigateTo({ url: '/pages/login/index' });
      return;
    }

    const file = this.data.attachment;
    const userIdx = this.data.turns.length;
    const aiIdx = userIdx + 1;
    const userTurn: MpTurn = { id: `u_${Date.now()}`, role: 'user', markdown: file ? file.name + '\n' + raw : raw };
    const aiTurn: MpTurn = { id: `a_${Date.now()}`, role: 'assistant', markdown: '' };

    this.setData({
      inputValue: '',
      attachment: null, isStreaming: true,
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
      { input: raw, locale: 'zh-CN', perm_mode: 'workspace_edit', session_id: this.data.sessionId, attachments: file ? [file] : [] },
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
        this.setData({ isStreaming: false, pendingQueue: [] });
      },
      (errMsg) => {
        if (batchTimer !== null) {
          clearTimeout(batchTimer);
          batchTimer = null;
        }
        deltaBuffer = '';
        this.setData({
          isStreaming: false, pendingQueue: [],
          [`turns[${aiIdx}].markdown`]: fullText || errMsg,
        });
      },
      (frame) => {
        if (frame.session_id && frame.session_id !== this.data.sessionId) this.setData({sessionId:frame.session_id});
        const {confirm,ask,deliverable} = frame;
        const cards: MpPendingCard[] = [];
        if (confirm) cards.push({kind:'confirm',id:confirm.ticket_id,actionId:confirm.ticket_id,headline:confirm.target_name,subline:confirm.summary,options:[]});
        if (ask) for (const q of ask.questions) cards.push({
          kind:'ask',id:ask.ask_id + ':' + q.id,actionId:ask.ask_id,questionId:q.id,headline:q.question,
          options:q.options.map(o => ({key:o.value,label:o.label})),
        });
        if (cards.length) this.setData({pendingQueue:[...this.data.pendingQueue,...cards]});
        if (deliverable) this.setData({[`turns[${aiIdx}].files`]:[...(this.data.turns[aiIdx]?.files || []),{name:deliverable.name,signedPath:deliverable.signed_url}]});
      },
    );
  },
});
