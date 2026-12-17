import { ChatFiles, ChatPrompt, ChatSteps } from './ChatTools';
import { FilePreviewPane } from '@/components/common/FilePreviewPane';
import { useChatStore } from '@/stores/useChatStore';
import { ArrowDownOutlined, CompassOutlined, EditOutlined, FileTextOutlined, PaperClipOutlined, SearchOutlined, ShareAltOutlined } from '@ant-design/icons';
import { Sender } from '@ant-design/x';
import { Alert, Button, Drawer, Dropdown, Flex, App, Modal, Popconfirm, Select, Spin, Typography } from 'antd';
import { lazy, Suspense, useLayoutEffect, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { careerApi, type ChatAction, type ChatFile, type ChatStep, type ChatMode, type CareerChat, type CareerResume } from '@/api/careerApi';
import { HubApiError } from '@/api/client';
import { AetherLogo } from '@/components/common/AetherLogo';
import { AssistantMarkdown, ProcessGroupCollapse } from '@/components/common/ChatResponse';
import { WorkspacePromptCard } from '@/components/common/WorkspaceUI';
import { useAuthStore } from '@/stores/useAuthStore';
import { ResumeFilePicker } from './ResumeFilePicker';
import { useNavigate, useOutletContext } from 'react-router-dom';
import type { CareerOutlet } from './ChatSidebar';
import './conversation.css';

const panels = {
  resume: lazy(() => import('./CareerResumePage')),
  recommendations: lazy(() => import('./CareerRecommendationsPage')),
  assessment: lazy(() => import('./CareerAssessmentPage')),
  network: lazy(() => import('./CareerNetworkPage')),

  coach: lazy(() => import('./CareerCoachPage')),
};
type Panel = keyof typeof panels;
type Intent = 'start' | 'match';
type Action = Panel | 'match' | 'start' | 'upload';
type Turn = { toolOnly?: boolean; attachments?: ChatFile[]; files?: ChatFile[]; steps?: ChatStep[]; running?: ChatStep; source?: CareerResume; user: string; reply: string; searching?: string; jobs?: CareerChat['messages'][number]['job_search']; actions?: Action[]; lines?: string[] };

function SearchProcess({ jobs, searching }: Pick<Turn, 'jobs' | 'searching'>) {
  const { t, i18n } = useTranslation();
  const locale = useAuthStore(state => state.locale);
  const query = jobs?.query ?? searching;
  if (!query) return null;
  const translated = (name: string) => ({
    zh: i18n.t(`career.dialogue.${name}`, { lng: 'zh-CN' }),
    en: i18n.t(`career.dialogue.${name}`, { lng: 'en-US' }),
  });
  const title = translated('jobResults');
  const snapshot = translated('snapshot');
  return <ProcessGroupCollapse locale={locale} isStreaming={!jobs}
    summary={t(jobs ? 'career.dialogue.searchDone' : 'career.dialogue.searching', { query, count: jobs?.results.length })}
    steps={[{
      key: 'search_jobs', toolName: 'search_jobs', title, sourceKind: 'cloud_calc', sourceLabel: translated('publishedJobs'),
      args: JSON.stringify({ query }), status: jobs ? 'ok' : 'running', durationMs: jobs?.duration_ms ?? -1,
      detail: jobs ? { zh: `${snapshot.zh} · ${jobs.version}`, en: `${snapshot.en} · ${jobs.version}` } : title,
    }]} />;
}

function chatTurns(chat: CareerChat): Turn[] {
  return chat.messages.flatMap((item, index) => item.role === 'user'
    ? [{ user: item.content, toolOnly: chat.messages[index + 1]?.tool_only, attachments: item.files, files: chat.messages[index + 1]?.files, steps: chat.messages[index + 1]?.steps, reply: chat.messages[index + 1]?.content ?? '', jobs: chat.messages[index + 1]?.job_search }] : []);
}

export default function CareerOverviewPage() {
  const token = useAuthStore((state) => state.accessToken);
  const tenant = useAuthStore((state) => state.tenantId);
  return token ? <Conversation key={JSON.stringify([tenant, token])} token={token} tenant={tenant} /> : null;
}

function Conversation({ token, tenant }: { token: string; tenant: string }) {
  const { t } = useTranslation();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [live, setLive] = useState<Turn>();
  const [away, setAway] = useState(false);
  const [prompt, setPrompt] = useState<ChatAction>();
  const [attachments, setAttachments] = useState<ChatFile[]>([]);
  const [mode, setMode] = useState<ChatMode>('workspace_edit');
  const fileInput = useRef<HTMLInputElement>(null);
  const canUpload = useAuthStore(s => s.isSuperAdmin || s.permissions?.includes('career.sandbox.invoke'));
  const closePreview = useChatStore(s => s.closeDossierPreview);
  useLayoutEffect(() => closePreview, [closePreview]);
  const [text, setText] = useState('');
  const [pasted, setPasted] = useState(false);
  const [answers, setAnswers] = useState<string[] | null>(null);
  const [editing, setEditing] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [pending, setPending] = useState(() => new URLSearchParams(window.location.search).get('chat') ? t('career.dialogue.busy') : '');
  const [problem, setProblem] = useState('');
  const [panel, setPanel] = useState<Panel>();
  const request = useRef<AbortController | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const field = useRef<React.ComponentRef<typeof Sender>>(null);
  const log = useRef<HTMLDivElement>(null);
  const busy = Boolean(pending);
  const drafting = editing || answers !== null;
  const chatTooLong = !drafting && text.length > 4000 && Array.from(text.trim()).length > 4000;
  const offerResume = (pasted || chatTooLong) && Boolean(text.trim());
  const empty = !turns.length && !pending && !drafting;
  const PanelContent = panel && panels[panel];
  const label = (name: string) => t(`career.chat.${name}`);
  const focus = () => requestAnimationFrame(() => field.current?.focus());
  useEffect(() => () => request.current?.abort(), []);
  function jumpToBottom() {
    log.current?.scrollTo({ top: 0 });
    setAway(false);
  }

  async function upload(files: File[]) {
    if (busy || !files.length) return;
    if (attachments.length + files.length > 5) return setProblem(copy('fileLimit'));
    setPending(t('workspace.uploadingFiles'));
    setProblem('');
    try {
      for (const file of files) {
        const saved = await careerApi.uploadChatFile(token, tenant, file);
        setAttachments(previous => [...previous.filter(f => f.path !== saved.path), saved]);
      }
    } catch (error) {
      setProblem(error instanceof HubApiError ? error.message : t('workspace.uploadFailed'));
    } finally {
      setPending('');
    }
  }

  function append(turn: Turn, keepInput = false) {
    setTurns((existing) => [...existing, turn]);
    if (!keepInput) {
      setPasted(false);
      setText('');
    }
    setProblem('');
    focus();
  }

  function cancelDraft() {
    setPasted(false);
    setEditing(false);
    setAnswers(null);
    setText('');
    setProblem('');
    focus();
  }

  function closeUpload() {
    setUploadOpen(false);
    setFile(null);
    setUploadError(null);
  }

  async function run(task: 'match' | 'parse', user: string, attachment?: File) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    setPending(label(task === 'match' ? 'finding' : 'loading'));
    setUploadError(null);
    setProblem('');
    try {
      if (task === 'match') {
        const result = await careerApi.createRecommendation(token, tenant, signal);
        if (signal.aborted) return;
        const lines = (result.occupations ?? []).slice(0, 3).map((item) =>
          t('career.chat.matchNote', { name: item.name, score: Math.round(item.score) }));
        append({ user, lines, reply: label(lines.length ? 'matched' : 'empty'), actions: ['recommendations', 'resume', 'assessment'] });
      } else {
        const resume = attachment
          ? await careerApi.uploadResumeFile(token, tenant, attachment, signal)
          : await careerApi.uploadResumeText(token, tenant, text.trim(), signal);
        if (signal.aborted) return;
        append({
          user: attachment?.name || label('submit'),
          reply: t('career.chat.parsed', { total: resume.skills?.length ?? 0 }),
          lines: [resume.skills?.slice(0, 10).map((skill) => skill.name).join(', '), ...(resume.warnings ?? [])].filter(Boolean),
          source: resume,
          actions: ['resume', 'match', 'coach'],
        }, Boolean(attachment));
        setSource(resume);
        setPanel('resume');
        if (attachment) closeUpload();
        else cancelDraft();
      }
    } catch (error) {
      if (signal.aborted) return;
      if (attachment) setUploadError(error instanceof HubApiError ? error.message : t('career.resume.uploadError'));
      else setProblem(label('error'));
    } finally {
      request.current = null;
      if (!signal.aborted) setPending('');
    }
  }

  function guide(intent: Intent, user: string) {
    if (intent === 'match') return void run('match', user);
    if (intent === 'start') {
      setAnswers([]);
      append({ user, reply: label('ask1') });
      return;
    }
  }

  const copy = (key: string) => t(`career.dialogue.${key}`);
  const [chat, setChat] = useState<CareerChat>();
  const [source, setSource] = useState<CareerResume>();
  const [resumeDirty, setResumeDirty] = useState(false);
  function closePanel() {
    const close = () => { setPanel(undefined); setSource(undefined); setResumeDirty(false); };
    if (resumeDirty) modal.confirm({ title: copy('discardTitle'), okText: copy('discard'), cancelText: copy('keepEditing'), onOk: close });
    else close();
  }
  const { controls, refreshChats } = useOutletContext<CareerOutlet>();
  const navigate = useNavigate();
  const { modal } = App.useApp();
  const [recovery, setRecovery] = useState<'' | 'synced' | 'syncFailed' | 'gone'>('');
  const blocked = recovery === 'syncFailed' || recovery === 'gone';
  const hasDraft = Boolean(text.trim() || answers?.length || attachments.length);

  useLayoutEffect(() => {
    controls.current = {
      guard(proceed) {
        if (busy) return;
        if (!hasDraft) return proceed();
        modal.confirm({ title: copy('discardTitle'), content: copy('discardBody'),
          okText: copy('discard'), cancelText: copy('keepEditing'), onOk: proceed });
      },
      open(id) {
        if (!id) return showChat();
        void withStatus(async () => showChat(await careerApi.openChat(token, tenant, id)), true);
      },
      renamed(saved) {
        if (saved.id === chat?.id && saved.messages.length === chat.messages.length) setChat(saved);
      },
    };
    return () => { controls.current = null; };
  });

  function unavailable() {
    setRecovery('gone');
    setChat(undefined);
    setTurns([]);
    navigate('/', { replace: true });
    refreshChats();
  }

  async function syncChat(id: string) {
    try {
      const latest = await careerApi.openChat(token, tenant, id);
      setChat(latest);
      setTurns(chatTurns(latest));
      setRecovery('synced');
      focus();
    } catch (error) {
      if (error instanceof HubApiError && error.errKey === 'err.career.not_found') unavailable();
      else setRecovery('syncFailed');
    }
  }

  function showChat(next?: CareerChat) {
    jumpToBottom();
    closePreview();
    setAttachments([]);
    setRecovery('');
    setChat(next);
    setTurns(next ? chatTurns(next) : []);
    cancelDraft();
    navigate(next ? `/?chat=${encodeURIComponent(next.id)}` : '/', { replace: true });
  }

  async function withStatus(operation: () => Promise<void>, switching = false) {
    if (busy) return;
    setPending(copy('busy'));
    setProblem('');
    try { await operation(); }
    catch (error) {
      if (chat && error instanceof HubApiError && error.errKey === 'err.career.chat_conflict') {
        await syncChat(chat.id);
      } else if (chat && !switching && error instanceof HubApiError && error.errKey === 'err.career.not_found') {
        unavailable();
      } else setProblem(error instanceof Error ? error.message : copy('error'));
    }
    finally { setPending(''); }
  }

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('chat');
    if (!id) return;
    let active = true;
    void careerApi.openChat(token, tenant, id).then((saved) => {
      if (active) showChat(saved);
    }).catch((error: unknown) => {
      if (!active) return;
      if (error instanceof HubApiError && error.errKey === 'err.career.not_found') unavailable();
      else setProblem(error instanceof Error ? error.message : t('career.dialogue.error'));
    }).finally(() => {
      if (active) setPending('');
    });
    return () => { active = false; };
  }, [token, tenant]);

  function submit() {
    const user = text.trim() || (!drafting && attachments.length ? copy('filePrompt') : '');
    if (busy || !user || uploadOpen) return;
    if (editing) return void run('parse', user);
    if (answers) {
      const next = [...answers, user];
      if (next.length < 4) {
        setAnswers(next);
        append({ user, reply: label(`ask${next.length + 1}`) });
      } else {
        const [target, education, experience, skills] = next;
        append({ user, reply: label('draftReady') });
        setAnswers(null);
        setEditing(true);
        setText(t('career.chat.draft', { target, education, experience, skills }));
      }
      return;
    }
    if (blocked || chatTooLong || request.current) return;
    void withStatus(async () => {
      const controller = new AbortController();
      request.current = controller;
      jumpToBottom();
      setLive({ user, reply: '', attachments });
      try {
        const saved = await careerApi.sendChat(token, tenant, {
          id: chat?.id, revision: chat?.revision ?? 0, text: user, consent: true, perm_mode: mode, paths: attachments.map(f => f.path!),
        }, controller.signal, event => {
          if (controller.signal.aborted) return;
          if (event.type === 'ask' || event.type === 'confirm') return setPrompt(event);
          if (event.type === 'step_result') setPrompt(undefined);
          setLive(turn => {
            if (event.type === 'step_start') return turn && { ...turn, running: event.step };
            if (event.type === 'step_result') return turn && { ...turn, running: undefined, steps: [...(turn.steps ?? []), event.step] };
            if (!turn) return turn;
            if (event.type === 'delta') return { ...turn, reply: turn.reply + event.text };
            if (event.type === 'tool_start') return { ...turn, searching: event.query };
            return event.type === 'tool_result' ? { ...turn, searching: undefined, jobs: event.search } : turn;
          });
        });
        if (controller.signal.aborted) return;
        setChat(saved);
        setRecovery('');
        const lastReply = saved.messages[saved.messages.length - 1];
        append({ user, reply: lastReply.content, toolOnly: lastReply.tool_only, jobs: lastReply.job_search, files: lastReply.files, steps: lastReply.steps, attachments: saved.messages.at(-2)?.files });
        setAttachments([]);
        navigate(`/?chat=${encodeURIComponent(saved.id)}`, { replace: true });
        refreshChats();
      } finally {
        request.current = null;
        setPrompt(undefined);
        setLive(undefined);
      }
    });
  }

  function action(value: Action) {
    if (value === 'upload') {
      setUploadOpen(true);
      picker.current?.click();
    }
    else if (value === 'start' || value === 'match') guide(value, label(value));
    else setPanel(value);
  }

  const submitLabel = label(editing ? 'submit' : 'send');
  return (
    <div className="career-chat-layout">
    <section className={`dsh-chat-stage conversation${empty ? ' is-empty' : ''}`} aria-label={t('career.nav.overview')}>
      {empty ? <header className="conversation-welcome">
        <Flex align="center" justify="center" gap={10}>
          <AetherLogo size={30} />
          <Typography.Title level={1}>{copy('welcome')}</Typography.Title>
        </Flex>
        <Typography.Text type="secondary">{copy('subtitle')}</Typography.Text>
      </header> : <div className="dsh-chat-scroller conversation-log" ref={log}
        onScroll={({ currentTarget }) => setAway(Math.abs(currentTarget.scrollTop) > 100)}>
        <div className="dsh-chat-bottom-spacer" />
        <div className="conversation-timeline" role="log" aria-live="polite" aria-busy={busy}>
        {(live ? [...turns, live] : turns).map((turn, index) => <article className="dsh-turn-round" key={`${chat?.id ?? 'new'}-${index}`}>
          <div className="dsh-msg-turn dsh-msg-turn--user">
            <ChatFiles files={turn.attachments} />
            <div className="dsh-user-bubble">{turn.user}</div>
          </div>
          <div className="dsh-msg-turn dsh-msg-turn--assistant">
          <ChatSteps steps={turn.steps} running={turn.running} />
          {(turn.jobs || turn.searching) && <SearchProcess jobs={turn.jobs} searching={turn.searching} />}
          {turn.toolOnly && <Typography.Text type="secondary">{copy('toolOnly')}</Typography.Text>}
          {turn.reply && <AssistantMarkdown content={turn.reply} streaming={turn === live} />}
          <ChatFiles files={turn.files} />
          {turn.jobs && <section className="conversation-jobs" aria-label={copy('jobResults')}>
            <h3>{copy('jobResults')} · {turn.jobs.query}</h3>
            {turn.jobs.results.length === 0 && <p>{copy('noJobs')}</p>}
            {turn.jobs.results.map((job) => <div className="conversation-job" key={job.id}>
              <strong>{job.title}</strong>
              <span className="conversation-job-pay">{copy('jobPay')} · {job.salary || copy('unspecified')}</span>
              <span>{job.company || copy('unspecified')}</span>
              <div className="conversation-job-meta">
                <span>{copy('jobCity')} · {job.cities || copy('unspecified')}</span>
                <span>{copy('jobEducation')} · {job.education || copy('unspecified')}</span>
                <span>{copy('jobIndustry')} · {job.industry || copy('unspecified')}</span>
              </div>
            </div>)}
            {turn.jobs.has_more && <p>{copy('firstFive')}</p>}
            <small>{copy('snapshot')} · {turn.jobs.version}</small>
          </section>}
          {turn.lines?.map((line, position) => <div key={position} className="conversation-result">{line}</div>)}
          {!!turn.actions?.length && <div className="conversation-actions">
            {turn.actions?.map((value) => <Button key={value} disabled={busy || drafting || (value === 'match' && Boolean(text.trim()))} onClick={() => { setSource(turn.source); action(value); }}>
              {value === 'resume' && turn.source ? t('career.cv.fill') : value in panels ? t(`career.nav.${value}`) : label(value)}
            </Button>)}
          </div>}
          </div>
        </article>)}
        {pending && !live?.reply && !live?.searching && !live?.running && <div role="status"><Spin size="small" /> {pending}</div>}
        {problem && <p role="alert">{problem}</p>}
        </div>
      </div>}
      <div className="dsh-composer-seat conversation-footer">
        {!empty && away && <div className="dsh-jump-bottom-wrap">
          <button type="button" className="dsh-jump-bottom-btn" onClick={jumpToBottom}>
            <ArrowDownOutlined />{t('workspace.jumpToBottom')}
          </button>
        </div>}
        {recovery && <div className="conversation-sync" role="status">
          <span>{copy(recovery)}</span>
          {recovery === 'syncFailed' && chat && <Button disabled={busy} onClick={() => withStatus(() => syncChat(chat.id))}>{copy('sync')}</Button>}
          {recovery === 'gone' && <Button disabled={busy} onClick={() => { setRecovery(''); focus(); }}>{copy('keepDraft')}</Button>}
        </div>}
        {empty && problem && <p role="alert">{problem}</p>}
        {prompt && <ChatPrompt key={prompt.type === 'ask' ? prompt.ask.ask_id : prompt.confirm.ticket_id}
          token={token} tenant={tenant} event={prompt} done={() => setPrompt(p => p === prompt ? undefined : p)} />}
        <div className="dsh-composer-box" hidden={!!prompt}>
          <input hidden multiple type="file" ref={fileInput} onChange={e => {
            void upload(Array.from(e.target.files ?? []));
            e.target.value = '';
          }} />
          {!live && <ChatFiles files={attachments} remove={busy ? undefined : key => setAttachments(list => list.filter(f => f.path !== key))} />}
          <Modal forceRender open={uploadOpen} title={label('upload')}
            okText={t(busy ? 'career.resume.parsing' : 'career.resume.parse')}
            okButtonProps={{ disabled: !file }} confirmLoading={busy}
            cancelButtonProps={{ disabled: busy }} closable={!busy}
            onCancel={() => { if (!busy) closeUpload(); }}
            onOk={() => { if (file && !busy) void run('parse', file.name, file); }}>
            <ResumeFilePicker inputRef={picker} selected={file} disabled={busy} onSelect={(selected, error) => {
              setFile(selected);
              setUploadError(error);
            }} />
            {uploadError && <Alert type="error" showIcon title={uploadError} />}
          </Modal>
          {drafting && <div className="conversation-mode">
            <span>{label(editing ? 'pasteHint' : 'start')}</span>
            <Popconfirm title={t('career.chat.modeExit') + '?'} okText={label('modeExit')} cancelText={label('edit')} onConfirm={cancelDraft}>
              <Button type="text" disabled={busy}>{t('career.common.cancel')}</Button>
            </Popconfirm>
          </div>}
            <Sender
              className="dsh-sender"
              ref={field}
              value={live ? '' : text}
              disabled={busy}
              aria-label={label(editing ? 'pasteHint' : 'input')}
              placeholder={label(editing ? 'pasteHint' : answers ? `ask${answers.length + 1}` : 'input')}
              autoSize={{ minRows: editing ? 5 : 2, maxRows: editing ? 9 : 6 }}
              onPaste={(event) => {
                if (!drafting && event.clipboardData.getData('text/plain').trim()) setPasted(true);
              }}
              onChange={(value) => {
                setText(value);
                if (!value.trim()) setPasted(false);
              }}
              onKeyDown={(event) => editing || event.nativeEvent.isComposing ? false : undefined}
              onSubmit={submit}
              suffix={false}
              footer={(_, { components: { SendButton } }) => (
                <Flex className="conversation-toolbar" align="center" justify={drafting ? 'end' : 'space-between'}>
                  {!drafting && <Flex align="center" wrap gap={2}>
                    <Dropdown trigger={['click']} placement="topLeft" disabled={busy} menu={{
                      items: [
                        { key: 'file', label: copy('uploadFile'), icon: <PaperClipOutlined />, disabled: !canUpload || mode === 'readonly' },
                        { key: 'resume', label: label('upload'), icon: <FileTextOutlined /> },
                        ...(offerResume ? [{ key: 'paste', label: label('saveResume'), icon: <EditOutlined /> }] : []),
                      ],
                      onClick: ({ key }) => {
                        if (key === 'file') fileInput.current?.click();
                        else if (key === 'resume') action('upload');
                        else void run('parse', text.trim());
                      },
                    }}>
                      <Button type="text" title={copy('attach')} aria-label={copy('attach')}
                        icon={<PaperClipOutlined />} disabled={busy} />
                    </Dropdown>
                  <Select<ChatMode> aria-label={copy('permissions')} variant="borderless" value={mode}
                    disabled={busy} onChange={setMode} popupMatchSelectWidth={false}
                    options={(['workspace_edit', 'confirm', 'readonly'] as const).map(value => ({ value, disabled: value === 'readonly' && !!attachments.length, label: copy(value === 'confirm' ? 'confirmExternal' : value) }))} />
                  </Flex>}
                  <SendButton
                    aria-label={submitLabel} title={submitLabel} shape={editing ? 'default' : 'circle'}
                    loading={busy} disabled={busy || (!text.trim() && (drafting || !attachments.length)) || chatTooLong || (!drafting && blocked)}
                  >{editing ? submitLabel : null}</SendButton>
                </Flex>
              )}
            />
        </div>
        {!drafting && <div className="conversation-notice" role="status">{chatTooLong ? label('chatTooLong') : copy('cloudNotice')}</div>}
        {empty && <section className="career-scene-section" aria-label={copy('scenes')}>
          <div className="career-scene-heading">
            <h2>{copy('scenes')}</h2>
            <Button type="link" icon={<ShareAltOutlined />} onClick={() => action('network')}>{copy('network')}</Button>
          </div>
          <div className="dsh-hero-grid">
            {([
              ['coach', <FileTextOutlined />, 'is-primary'],
              ['start', <EditOutlined />, 'is-warning'],
              ['match', <SearchOutlined />, 'is-info'],
              ['assessment', <CompassOutlined />, 'is-success'],
            ] as const).map(([scene, icon, toneClass]) => (
              <WorkspacePromptCard
                key={scene} icon={icon} toneClass={toneClass}
                label={copy(scene === 'start' ? 'manual' : scene)}
                description={copy(`${scene}Hint`)}
                disabled={Boolean(text.trim()) && (scene === 'start' || scene === 'match')}
                onClick={() => action(scene)}
              />
            ))}
          </div>
        </section>}
      </div>
      <Drawer title={panel && t(`career.nav.${panel}`)} open={Boolean(panel)} size="min(920px, 94vw)" onClose={closePanel} destroyOnHidden>
        {PanelContent && <Suspense fallback={<Spin />}><PanelContent source={panel === 'resume' ? source : undefined} onDirty={setResumeDirty} /></Suspense>}
      </Drawer>
    </section>
    <FilePreviewPane />
    </div>
  );
}
