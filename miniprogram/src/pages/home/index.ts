import { mpCareerApi, type ChatAction, type ChatFile, type ChatMode, type CareerChat, type ChatJobSearch, type ChatSummary } from '../../api/career';
import { MpApiError, previewOrForwardDossier } from '../../api/client';
import { t } from '../../i18n/index';
import { getMpAuth } from '../../stores/auth';
import { applyCareerChrome, openResumePicker, requireMpAuth, showMpError } from '../../utils/career';

function labels() {
  const names = ['exitCode', 'toolOnly', 'workspace_edit', 'confirmExternal', 'readonly', 'approve', 'reject', 'skipAsk', 'attach', 'uploadFile', 'uploadResume', 'filePrompt', 'removeFile', 'submitAsk', 'step_error', 'step_ok', 'step_running', 'searching', 'searchDone', 'resultCount', 'jobResults', 'snapshot', 'noJobs', 'firstFive', 'unspecified', 'jobPay', 'jobCity', 'jobEducation', 'jobIndustry',
    'discardTitle', 'discardBody', 'discard', 'keepEditing', 'deleteDraft', 'synced', 'syncFailed', 'sync', 'gone', 'keepDraft', 'welcome', 'subtitle', 'input', 'send', 'busy', 'error', 'cloudNotice', 'history', 'new',
    'rename', 'delete', 'confirm', 'more', 'empty', 'scenes', 'upload', 'coach', 'match', 'assessment', 'network', 'cancel'];
  const result: Record<string, string> = {};
  names.forEach((name) => { result[name] = t(`career.dialogue.${name}`); });
  return result;
}

let owner = '';
type LiveReply = { tool?: string; content: string; searching?: string; job_search?: ChatJobSearch };
const markdown = (content: string) => content.replace(/!\[/g, '！[');
function displayChat(chat: CareerChat) {
  return { ...chat, messages: chat.messages.map(item => item.role === 'assistant' ? { ...item, content: markdown(item.content) } : item) };
}
Page({
  data: {
    attachment: null as ChatFile | null, actionPrompt: null as ChatAction | null, argumentText: '', chosen: [] as string[],
    mode: 'workspace_edit' as ChatMode,
    labels: labels(), chat: null as CareerChat | null, text: '', busy: false,
    live: null as LiveReply | null, expanded: -1,
    recovery: '' as '' | 'synced' | 'syncFailed' | 'gone',
    history: [] as ChatSummary[], listing: false, more: false, scrollTo: '',
  },
  onShow() {
    applyCareerChrome();
    const auth = requireMpAuth();
    if (!auth) return;
    if (owner !== auth.token) {
      owner = auth.token;
      this.reset();
    }
    this.setData({ labels: labels() });
  },
  reset() {
    this.setData({ attachment: null, actionPrompt: null, chosen: [], chat: null, live: null, expanded: -1, recovery: '', text: '', history: [], listing: false, busy: false, scrollTo: '' });
  },
  toggleProcess(event: WechatMiniprogram.TouchEvent) {
    const index = Number(event.currentTarget.dataset.index);
    this.setData({ expanded: this.data.expanded === index ? -1 : index });
  },
  input(event: WechatMiniprogram.CustomEvent<{ value: string }>) {
    this.setData({ text: event.detail.value });
  },
  async perform(action: string, id = '', title = '') {
    const auth = requireMpAuth();
    if (!auth || this.data.busy || auth.token !== owner) return;
    if (action === 'send' && (this.data.recovery === 'syncFailed' || this.data.recovery === 'gone')) return;
    const { chat, text, history } = this.data;
    const { token, tenantId } = auth;
    const valid = () => getMpAuth()?.token === token && getMpAuth()?.tenantId === tenantId && owner === token;
    this.setData({ busy: true });
    try {
      if (action === 'list' || action === 'more') {
        const previous = action === 'list' ? [] : history;
        const page = await mpCareerApi.chats(token, tenantId, previous.length / 30 + 1);
        if (valid()) this.setData({ history: previous.concat(page), listing: true, more: page.length === 30 });
        return;
      }
      if (action === 'delete') {
        await mpCareerApi.deleteChat(token, tenantId, id);
        if (valid()) this.reset();
        return;
      }
      let saved: CareerChat;
      if (action === 'send' && (text.trim() || this.data.attachment)) {
        let content = '';
        this.setData({ live: { content }, scrollTo: 'live-reply' });
        saved = await mpCareerApi.sendChat(token, tenantId, { id: chat?.id, revision: chat?.revision ?? 0, text: text.trim() || this.data.labels.filePrompt, consent: true,
          ...(this.data.attachment?.path ? { paths: [this.data.attachment.path] } : {}),
          ...(this.data.mode === 'workspace_edit' ? {} : { perm_mode: this.data.mode }),
        }, event => {
          if (!valid()) return;
          if (event.type === 'confirm' || event.type === 'ask') {
            this.setData({ actionPrompt: event, chosen: [], argumentText: event.type === 'confirm' ? JSON.stringify(event.confirm.arguments) : '' });
          } else if (event.type === 'step_start') this.setData({ 'live.tool': event.step.code });
          else if (event.type === 'step_result') this.setData({ actionPrompt: null, 'live.tool': '' });
          else if (event.type === 'delta') {
            content += event.text;
            this.setData({ 'live.content': markdown(content) });
          } else if (event.type === 'tool_start') this.setData({ 'live.searching': event.query });
          else if (event.type === 'tool_result') this.setData({ 'live.job_search': event.search, 'live.searching': '' });
        });
      } else if (action === 'open') {
        saved = await mpCareerApi.openChat(token, tenantId, id);
      } else if (action === 'rename' && title.trim()) {
        saved = await mpCareerApi.renameChat(token, tenantId, id, title.trim());
      } else return;
      if (valid()) this.setData({ chat: displayChat(saved), live: null, expanded: -1, recovery: '', listing: false,
        attachment: action === 'rename' ? this.data.attachment : null, text: action === 'rename' ? text : '', scrollTo: `msg-${saved.messages.length - 1}` });
    } catch (error) {
      if (!valid()) return;
      if (chat && (action === 'send' || action === 'rename' || action === 'delete') && error instanceof MpApiError) {
        if (error.errKey === 'err.career.chat_conflict') {
          await this.syncChat(chat.id, token, tenantId);
          return;
        }
        if (error.errKey === 'err.career.not_found') {
          this.setData({ recovery: 'gone', chat: null, history: [], scrollTo: '' });
          return;
        }
      }
      showMpError(error, this.data.labels.error);
    } finally {
      if (valid()) this.setData({ busy: false, live: null, actionPrompt: null });
    }
  },
  async syncChat(id: string, token: string, tenantId: string) {
    const valid = () => getMpAuth()?.token === token && owner === token && this.data.chat?.id === id;
    try {
      const latest = await mpCareerApi.openChat(token, tenantId, id);
      if (valid()) this.setData({ chat: displayChat(latest), live: null, recovery: 'synced',
        scrollTo: `msg-${latest.messages.length - 1}` });
    } catch (error) {
      if (!valid()) return;
      if (error instanceof MpApiError && error.errKey === 'err.career.not_found') {
        this.setData({ recovery: 'gone', chat: null, history: [], scrollTo: '' });
      } else {
        this.setData({ recovery: 'syncFailed' });
      }
    }
  },
  async retrySync() {
    const auth = requireMpAuth();
    if (!auth || owner !== auth.token || !this.data.chat || this.data.busy) return;
    this.setData({ busy: true });
    try { await this.syncChat(this.data.chat.id, auth.token, auth.tenantId); }
    finally { if (getMpAuth()?.token === auth.token && owner === auth.token) this.setData({ busy: false }); }
  },
  keepDraft() {
    if (this.data.recovery !== 'gone' || this.data.busy) return;
    this.setData({ recovery: '', chat: null, scrollTo: '' });
  },
  chooseMode() {
    const { labels } = this.data;
    wx.showActionSheet({ itemList: this.data.attachment ? [labels.workspace_edit, labels.confirmExternal] : [labels.workspace_edit, labels.confirmExternal, labels.readonly],
      success: res => this.setData({ mode: (['workspace_edit', 'confirm', 'readonly'] as const)[res.tapIndex] }) });
  },
  chooseAttachment() {
    const { labels, busy, mode } = this.data;
    if (busy) return;
    const account = owner;
    const actions = mode === 'readonly' ? [labels.uploadResume] : [labels.uploadFile, labels.uploadResume];
    wx.showActionSheet({ itemList: actions, success: ({ tapIndex }) => {
      if (!account || account !== owner || getMpAuth()?.token !== owner || this.data.busy) return;
      if (actions[tapIndex] === labels.uploadResume) openResumePicker();
      else this.attach();
    } });
  },
  attach() {
    const auth = requireMpAuth();
    if (!auth || this.data.busy || owner !== auth.token || this.data.mode === 'readonly') return;
    wx.chooseMessageFile({ count: 1, type: 'file', success: async result => {
      if (getMpAuth()?.token !== auth.token || this.data.busy || !result.tempFiles.length) return;
      this.setData({ busy: true });
      try {
        const attachment = await mpCareerApi.uploadChatFile(auth.token, auth.tenantId, result.tempFiles[0].path);
        if (owner === auth.token && getMpAuth()?.token === owner) this.setData({ attachment });
      } catch (error) { if (owner === auth.token) showMpError(error, this.data.labels.error); }
      finally { if (owner === auth.token) this.setData({ busy: false }); }
    } });
  },
  detach() { if (!this.data.busy) this.setData({ attachment: null }); },
  preview(event: WechatMiniprogram.TouchEvent) {
    const { url, name } = event.currentTarget.dataset;
    if (owner && getMpAuth()?.token === owner && url) previewOrForwardDossier(url, name, 'preview');
  },
  selectAnswer(event: WechatMiniprogram.TouchEvent) {
    const { actionPrompt, chosen } = this.data;
    if (actionPrompt?.type !== 'ask') return;
    const value = event.currentTarget.dataset.value as string;
    const multi = actionPrompt.ask.questions[0].multi_select;
    this.setData({ chosen: !multi ? [value] : chosen.includes(value) ? chosen.filter(v => v !== value) : [...chosen, value] });
  },
  async respond(event: WechatMiniprogram.TouchEvent) {
    const auth = requireMpAuth();
    const { actionPrompt: prompt, chosen } = this.data;
    if (!auth || owner !== auth.token || !prompt) return;
    const accept = event.currentTarget.dataset.choice === 'yes';
    const id = prompt.type === 'ask' ? prompt.ask.ask_id : prompt.confirm.ticket_id;
    try {
      await mpCareerApi.resolveAction(auth.token, auth.tenantId, id, prompt.type === 'confirm'
        ? { kind: 'confirm', decision: accept ? 'approved' : 'rejected' }
        : { kind: 'ask', cancelled: !accept, answers: { [prompt.ask.questions[0].id]: chosen.join('、') } });
      if (owner === auth.token && this.data.actionPrompt === prompt) this.setData({ actionPrompt: null });
    } catch (error) { if (owner === auth.token) showMpError(error, this.data.labels.error); }
  },
  send() { void this.perform('send'); },
  history() { void this.perform('list'); },
  more() { void this.perform('more'); },
  close() { this.setData({ listing: false }); },
  confirmSwitch(next: () => void) {
    if (this.data.busy || !owner || getMpAuth()?.token !== owner) return;
    if (!this.data.text.trim() && !this.data.attachment) {
      next();
      return;
    }
    const { labels, text, chat, attachment } = this.data;
    const account = owner;
    wx.showModal({
      title: labels.discardTitle, content: labels.discardBody,
      confirmText: labels.discard, cancelText: labels.cancel,
      success: (result) => {
        if (result.confirm && !this.data.busy && account === owner && getMpAuth()?.token === account &&
            this.data.text === text && this.data.attachment?.path === attachment?.path && this.data.chat?.id === chat?.id) next();
      },
    });
  },
  newChat() { this.confirmSwitch(() => this.reset()); },
  open(event: WechatMiniprogram.TouchEvent) {
    const id = event.currentTarget.dataset.id;
    if (!id || this.data.busy) return;
    if (id === this.data.chat?.id) {
      this.close();
      return;
    }
    this.confirmSwitch(() => { void this.perform('open', id); });
  },
  rename() {
    const chat = this.data.chat;
    if (!chat) return;
    wx.showModal({ title: this.data.labels.rename, editable: true, content: chat.title,
      success: (result) => { if (result.confirm) void this.perform('rename', chat.id, result.content ?? ''); } });
  },
  remove() {
    const chat = this.data.chat;
    if (!chat) return;
    wx.showModal({ title: this.data.text.trim() ? this.data.labels.deleteDraft : this.data.labels.confirm,
      success: (result) => { if (result.confirm) void this.perform('delete', chat.id); } });
  },
  network() { wx.navigateTo({ url: '/pages/network/index' }); },
  match() { wx.navigateTo({ url: '/pages/recommend/index' }); },
  coach() { wx.navigateTo({ url: '/pages/coach/index' }); },
  assessment() { wx.navigateTo({ url: '/pages/assessment/index' }); },
});
