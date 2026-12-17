import {
  ArrowDownOutlined,
  AudioFilled,
  AudioOutlined,
  BulbOutlined,
  CalculatorOutlined,
  CheckOutlined,
  CloudServerOutlined,
  CopyOutlined,
  DatabaseOutlined,
  DesktopOutlined,
  DislikeFilled,
  DislikeOutlined,
  DownOutlined,
  FileTextOutlined,
  FolderOpenOutlined,
  FundProjectionScreenOutlined,
  LaptopOutlined,
  LikeFilled,
  LikeOutlined,
  LoadingOutlined,
  PlusOutlined,
  RightOutlined,
  SafetyOutlined,
  ShareAltOutlined,
  ThunderboltOutlined,
  UploadOutlined,
} from '@ant-design/icons';
import { FileCard, Sender } from '@ant-design/x';
import XMarkdown from '@ant-design/x-markdown';
import {
  App as AntdApp,
  Button,
  Dropdown,
  Empty,
  Flex,
  Select,
  Space,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import {
  type ChangeEvent,
  type DragEvent,
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { hubApi } from '@/api/hubApi';
import { EChart } from '@/components/charts/EChart';
import { AetherLogo } from '@/components/common/AetherLogo';
import { WorkspacePromptCard } from '@/components/common/WorkspaceUI';
import { ArtifactFileList } from '@/components/common/ArtifactFileList';
import { ComposerActionQueue } from '@/components/common/ComposerActionQueue';
import { RemoteDirPickerModal } from '@/components/common/RemoteDirPickerModal';
import type { SupportedLocale } from '@/i18n';
import { useAuthStore } from '@/stores/useAuthStore';
import { useChatStore } from '@/stores/useChatStore';
import type { ChartCssPalette } from '@/theme/antdTheme';
import {
  type BoundLocalDir,
  type DeliverableRef,
  L,
  type ProcessEntry,
  type ProducedFileItem,
  type RichSession,
  type ToolCallStep,
  type TurnAttachmentItem,
  type TurnTimelineBlock,
} from '@/types/domain';

export type ChatViewTab = 'chat' | 'trace' | 'artifacts';

interface ChatStageProps {
  activeViewTab: ChatViewTab;
}

interface AttachedItem {
  key: string;
  name: string;
  byte: number;
  uploading: boolean;
  uploaded?: TurnAttachmentItem;
}

interface BrowserSpeechRecognitionEvent {
  results: ArrayLike<{
    isFinal: boolean;
    0: { transcript: string };
  }>;
}

interface BrowserSpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => BrowserSpeechRecognition;

function presetIconForExt(
  ext: string,
): 'default' | 'excel' | 'image' | 'markdown' | 'pdf' | 'ppt' | 'word' | 'zip' | 'javascript' | 'python' {
  const upper = ext.toUpperCase();
  if (upper === 'PDF') return 'pdf';
  if (upper === 'XLSX' || upper === 'XLS' || upper === 'CSV' || upper === 'TSV') return 'excel';
  if (upper === 'PPTX' || upper === 'PPT') return 'ppt';
  if (upper === 'DOCX' || upper === 'DOC') return 'word';
  if (upper === 'MD') return 'markdown';
  if (['PNG', 'JPG', 'JPEG', 'WEBP', 'GIF', 'SVG'].includes(upper)) return 'image';
  if (upper === 'PY') return 'python';
  if (upper === 'JS' || upper === 'TS') return 'javascript';
  if (upper === 'ZIP') return 'zip';
  return 'default';
}

function formatMsSeconds(ms?: number): string | undefined {
  if (!ms || ms <= 0) return undefined;
  const sec = Math.max(0.1, ms / 1000);
  return sec >= 10 ? String(Math.round(sec)) : sec.toFixed(1);
}

function formatTotalSeconds(steps: ToolCallStep[]): string {
  const totalMs = steps.reduce((acc, s) => acc + (s.durationMs || 0), 0);
  return formatMsSeconds(totalMs) ?? '0.1';
}

interface ProcessGroupCollapseProps {
  entries?: ProcessEntry[];
  thinkingText?: string;
  thinkingMs?: number;
  thinkingStartedAt?: number;
  thinkingDone?: boolean;
  steps?: ToolCallStep[];
  isStreaming?: boolean;
  locale: SupportedLocale;
  onPreviewProduced?: (pf: ProducedFileItem) => void;
}

/**
 * Chronological collapsible process card for contiguous Deep Thinking (`reasoning`) and Tool Calls (`function_call`):
 * - Preserves exact arrival order inside the group (e.g. `Think 1 -> Tool 1 -> Think 2 -> Tool 2`)
 * - Whenever intermediate Markdown text is emitted, the current ProcessGroupCollapse closes & auto-collapses,
 *   the intermediate Markdown renders directly below it, and subsequent tools/thoughts open a new ProcessGroupCollapse
 */
function ProcessGroupCollapse({
  entries,
  thinkingText,
  thinkingMs,
  thinkingStartedAt,
  thinkingDone = true,
  steps,
  isStreaming = false,
  locale,
  onPreviewProduced,
}: ProcessGroupCollapseProps) {
  const { t } = useTranslation();

  const resolvedEntries = useMemo<ProcessEntry[]>(() => {
    if (entries && entries.length > 0) return entries;
    const built: ProcessEntry[] = [];
    if (thinkingText && thinkingText.trim().length > 0) {
      built.push({
        key: 'rs_legacy',
        kind: 'thinking',
        text: thinkingText,
        durationMs: thinkingMs,
        startedAt: thinkingStartedAt,
        done: thinkingDone,
      });
    }
    for (const st of steps ?? []) {
      built.push({ key: st.key, kind: 'tool', step: st });
    }
    return built;
  }, [entries, steps, thinkingDone, thinkingMs, thinkingStartedAt, thinkingText]);

  const thinkEntries = useMemo(
    () => resolvedEntries.filter((e): e is Extract<ProcessEntry, { kind: 'thinking' }> => e.kind === 'thinking'),
    [resolvedEntries],
  );
  const toolEntries = useMemo(
    () => resolvedEntries.filter((e): e is Extract<ProcessEntry, { kind: 'tool' }> => e.kind === 'tool'),
    [resolvedEntries],
  );
  const stepsList = useMemo(() => toolEntries.map((e) => e.step), [toolEntries]);

  const activeThinking = thinkEntries.find((e) => !e.done);
  const hasThinking = thinkEntries.length > 0;
  const hasRunningStep = stepsList.some((s) => s.status === 'running');
  const isActivelyWorking = isStreaming && (Boolean(activeThinking) || hasRunningStep);

  const userToggledRef = useRef(false);
  const [groupOpen, setGroupOpen] = useState<boolean>(() => isActivelyWorking);
  const [openEntryKeys, setOpenEntryKeys] = useState<Record<string, boolean>>({});
  const [nowTs, setNowTs] = useState<number>(() => Date.now());

  useEffect(() => {
    if (!activeThinking?.startedAt) return undefined;
    const timer = window.setInterval(() => {
      setNowTs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [activeThinking?.startedAt]);

  useEffect(() => {
    if (userToggledRef.current) return;
    setGroupOpen(isActivelyWorking);
  }, [isActivelyWorking]);

  const liveActiveThinkSec = activeThinking?.startedAt
    ? Math.max(1, Math.round((nowTs - activeThinking.startedAt) / 1000))
    : 1;

  const totalThinkMs = useMemo(
    () => thinkEntries.reduce((acc, e) => acc + (e.durationMs || 0), 0),
    [thinkEntries],
  );
  const totalSec = useMemo(() => formatTotalSeconds(stepsList), [stepsList]);
  const thinkSecStr = useMemo(
    () => formatMsSeconds(totalThinkMs) ?? (activeThinking ? String(liveActiveThinkSec) : undefined),
    [activeThinking, liveActiveThinkSec, totalThinkMs],
  );

  if (resolvedEntries.length === 0) {
    return null;
  }

  const toggleEntry = (key: string, defaultOpen = false) => {
    setOpenEntryKeys((prev) => ({ ...prev, [key]: !(prev[key] ?? defaultOpen) }));
  };

  const renderSummaryLabel = () => {
    if (hasThinking && stepsList.length === 0) {
      if (activeThinking) {
        return (
          <>
            <BulbOutlined style={{ fontSize: 12.5, color: 'var(--ant-color-primary)' }} />
            <span>{t('workspace.thinkingActive', { sec: liveActiveThinkSec })}</span>
          </>
        );
      }
      return (
        <>
          <BulbOutlined style={{ fontSize: 12.5 }} />
          <span>
            {thinkSecStr
              ? t('workspace.thinkingDone', { sec: thinkSecStr })
              : t('workspace.thinkingDoneShort')}
          </span>
        </>
      );
    }

    if (activeThinking) {
      return (
        <>
          <LoadingOutlined style={{ fontSize: 12, color: 'var(--ant-color-primary)' }} />
          <span>{t('workspace.thinkingActive', { sec: liveActiveThinkSec })}</span>
        </>
      );
    }

    if (hasRunningStep) {
      return (
        <>
          <LoadingOutlined style={{ fontSize: 12, color: 'var(--ant-color-primary)' }} />
          <span>{t('workspace.processRunningTools', { count: stepsList.length })}</span>
        </>
      );
    }

    if (hasThinking && stepsList.length > 0) {
      return (
        <span>
          {t('workspace.processCompletedWithThink', {
            thinkSec: thinkSecStr ?? '1.0',
            count: stepsList.length,
          })}
        </span>
      );
    }

    return <span>{t('workspace.processCompleted', { count: stepsList.length, sec: totalSec })}</span>;
  };

  const singleThinkingOnly = resolvedEntries.length === 1 && resolvedEntries[0].kind === 'thinking';

  return (
    <div className={`dsh-process-group${groupOpen ? ' is-open' : ''}`}>
      <button
        type="button"
        className="dsh-process-trigger"
        aria-expanded={groupOpen}
        onClick={() => {
          userToggledRef.current = true;
          setGroupOpen((v) => !v);
        }}
      >
        {renderSummaryLabel()}
        <DownOutlined className="dsh-process-chevron" />
      </button>

      {groupOpen && (
        <div className="dsh-process-list">
          {singleThinkingOnly && resolvedEntries[0].kind === 'thinking' ? (
            <div className="dsh-think-body" style={{ marginInlineStart: 0 }}>
              {resolvedEntries[0].text}
              {!resolvedEntries[0].done && <span className="dsh-stream-caret" />}
            </div>
          ) : (
            resolvedEntries.map((entry) => {
              if (entry.kind === 'thinking') {
                const defaultThinkOpen = !entry.done;
                const subOpen = openEntryKeys[entry.key] ?? defaultThinkOpen;
                const entrySec = entry.done
                  ? formatMsSeconds(entry.durationMs)
                  : entry.startedAt
                    ? String(Math.max(1, Math.round((nowTs - entry.startedAt) / 1000)))
                    : '1';
                return (
                  <div key={entry.key} className={`dsh-tool-item${subOpen ? ' is-open' : ''}`}>
                    <button
                      type="button"
                      className="dsh-tool-row"
                      aria-expanded={subOpen}
                      onClick={() => toggleEntry(entry.key, defaultThinkOpen)}
                    >
                      <BulbOutlined
                        style={{
                          fontSize: 12,
                          color: !entry.done
                            ? 'var(--ant-color-primary)'
                            : 'var(--ant-color-text-tertiary)',
                          flexShrink: 0,
                        }}
                      />
                      <span className="dsh-tool-title">
                        {!entry.done
                          ? t('workspace.thinkingActive', { sec: entrySec })
                          : entrySec
                            ? t('workspace.thinkingDone', { sec: entrySec })
                            : t('workspace.thinkingDoneShort')}
                      </span>
                      <RightOutlined className="dsh-tool-arrow" />
                    </button>
                    {subOpen && (
                      <div className="dsh-think-body">
                        {entry.text}
                        {!entry.done && <span className="dsh-stream-caret" />}
                      </div>
                    )}
                  </div>
                );
              }

              const st = entry.step;
              const stepOpen = Boolean(openEntryKeys[st.key]);
              const isRunning = st.status === 'running';
              const isErr = st.status === 'error';
              const cleanArgs = st.args && st.args.trim() !== '{}' ? st.args.trim() : '';

              return (
                <div key={st.key} className={`dsh-tool-item${stepOpen ? ' is-open' : ''}`}>
                  <button
                    type="button"
                    className="dsh-tool-row"
                    aria-expanded={stepOpen}
                    onClick={() => toggleEntry(st.key, false)}
                  >
                    {isRunning ? (
                      <LoadingOutlined
                        style={{ fontSize: 11, color: 'var(--ant-color-primary)', flexShrink: 0 }}
                      />
                    ) : (
                      <span className={`dsh-tool-dot${isErr ? ' is-error' : ''}`} />
                    )}
                    <span className="dsh-tool-title">{L(locale, st.title)}</span>
                    <span className="dsh-tool-duration">
                      {isRunning ? '…' : `${st.durationMs}ms`}
                    </span>
                    <RightOutlined className="dsh-tool-arrow" />
                  </button>

                  {stepOpen && (
                    <div className="dsh-tool-detail">
                      <Flex align="center" gap={6} wrap style={{ marginBottom: 4 }}>
                        <Tag style={{ marginInlineEnd: 0, fontSize: 11 }}>{L(locale, st.sourceLabel)}</Tag>
                        <Typography.Text code style={{ fontSize: 11 }}>
                          {st.toolName}
                        </Typography.Text>
                      </Flex>
                      {cleanArgs && (
                        <div
                          style={{
                            marginBottom: 4,
                            fontFamily: 'var(--ant-font-family-code)',
                            fontSize: 11.5,
                            color: 'var(--ant-color-text-tertiary)',
                            overflowWrap: 'anywhere',
                          }}
                        >
                          {cleanArgs}
                        </div>
                      )}
                      <div>{L(locale, st.detail)}</div>
                      {st.producedFiles && st.producedFiles.length > 0 && (
                        <Flex align="center" gap={6} wrap style={{ marginTop: 8 }}>
                          <Typography.Text type="secondary" style={{ fontSize: 11.5 }}>
                            {t('workspace.stepProducedFiles')}:
                          </Typography.Text>
                          {st.producedFiles.map((pf) => (
                            <Tag
                              key={pf.path}
                              icon={<FileTextOutlined />}
                              color="processing"
                              style={{
                                marginInlineEnd: 0,
                                cursor: 'pointer',
                                fontSize: 11.5,
                              }}
                              onClick={() => onPreviewProduced?.(pf)}
                            >
                              {pf.name} · {pf.sizeLabel}
                            </Tag>
                          ))}
                        </Flex>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}

const LiveStreamingTurn = memo(function LiveStreamingTurn({ locale }: { locale: SupportedLocale }) {
  const { t } = useTranslation();
  const isStreaming = useChatStore((s) => s.isStreaming);
  const streamingBlocks = useChatStore((s) => s.streamingBlocks);
  const streamingDeliverables = useChatStore((s) => s.streamingDeliverables);
  const openFilePreview = useChatStore((s) => s.openFilePreview);

  if (!isStreaming) {
    return null;
  }

  return (
    <div className="dsh-msg-turn dsh-msg-turn--assistant">
      {streamingBlocks.length === 0 && streamingDeliverables.length === 0 && (
        <div className="dsh-process-group">
          <Space size={6} style={{ color: 'var(--ant-color-text-tertiary)', fontSize: 13 }}>
            <LoadingOutlined />
            <span>{t('workspace.processRunning')}</span>
          </Space>
        </div>
      )}

      {streamingBlocks.length > 0 && (
        <Flex vertical gap={12}>
          {streamingBlocks.map((blk) =>
            blk.kind === 'process' ? (
              <ProcessGroupCollapse
                key={blk.key}
                entries={blk.entries}
                isStreaming
                locale={locale}
                onPreviewProduced={(pf) =>
                  openFilePreview({
                    id: pf.path,
                    sandboxPath: pf.path,
                    canArchive: true,
                    fileName: pf.name,
                    ext: pf.ext,
                    sizeLabel: pf.sizeLabel,
                    signedUrl: pf.signedUrl,
                    storageDriver: 'sandbox',
                  })
                }
              />
            ) : (
              <div key={blk.key} className="workspace-markdown">
                <XMarkdown
                  content={blk.markdown}
                  streaming={!blk.done ? { hasNextChunk: true, tail: true } : undefined}
                />
              </div>
            ),
          )}
        </Flex>
      )}

      {streamingDeliverables.length > 0 && (
        <div style={{ marginTop: streamingBlocks.length > 0 ? 12 : 4 }}>
          <FileCard.List
            size="small"
            overflow="wrap"
            items={streamingDeliverables.map((doc) => ({
              key: doc.id,
              name: L(locale, doc.fileName),
              icon: presetIconForExt(doc.ext),
              description: `${doc.ext} · ${doc.sizeLabel}`,
              onClick: () =>
                openFilePreview({
                  id: doc.id,
                  fileId: doc.fileId,
                  archivedDossierId: doc.archivedDossierId,
                  canArchive: true,
                  fileName: L(locale, doc.fileName),
                  ext: doc.ext,
                  sizeLabel: doc.sizeLabel,
                  signedUrl: doc.signedUrl,
                }),
            }))}
          />
        </div>
      )}
    </div>
  );
});

export function ChatStage({ activeViewTab }: ChatStageProps) {
  const { t } = useTranslation();
  const { message } = AntdApp.useApp();

  const accessToken = useAuthStore((s) => s.accessToken);
  const tenantId = useAuthStore((s) => s.tenantId);
  const locale = useAuthStore((s) => s.locale);
  const openLoginModal = useAuthStore((s) => s.openLoginModal);

  const sessions = useChatStore((s) => s.sessions);
  const projects = useChatStore((s) => s.projects);
  const selectedProjectId = useChatStore((s) => s.selectedProjectId);
  const openNewGroupModal = useChatStore((s) => s.openNewGroupModal);
  const openEditGroupModal = useChatStore((s) => s.openEditGroupModal);
  const activeSessionId = useChatStore((s) => s.activeSessionId);
  const selectedModel = useChatStore((s) => s.selectedModel);
  const availableModels = useChatStore((s) => s.availableModels);
  const refreshAvailableModels = useChatStore((s) => s.refreshAvailableModels);
  const setSelectedModel = useChatStore((s) => s.setSelectedModel);
  const permMode = useChatStore((s) => s.permMode);
  const setPermMode = useChatStore((s) => s.setPermMode);
  const pcBridgeOnline = useChatStore((s) => s.pcBridgeOnline);
  const draftLocalDir = useChatStore((s) => s.draftLocalDir);
  const setDraftLocalDir = useChatStore((s) => s.setDraftLocalDir);
  const bindSessionLocalDir = useChatStore((s) => s.bindSessionLocalDir);
  const isStreaming = useChatStore((s) => s.isStreaming);
  const sendInteractivePrompt = useChatStore((s) => s.sendInteractivePrompt);
  const stopStreaming = useChatStore((s) => s.stopStreaming);
  const resolveConfirmAction = useChatStore((s) => s.resolveConfirmAction);
  const resolveAskAction = useChatStore((s) => s.resolveAskAction);
  const dossiers = useChatStore((s) => s.dossiers);
  const archiveFileToDossier = useChatStore((s) => s.archiveFileToDossier);
  const openFilePreview = useChatStore((s) => s.openFilePreview);

  const [inputVal, setInputVal] = useState('');
  const [attachments, setAttachments] = useState<AttachedItem[]>([]);
  const [dirPickerOpen, setDirPickerOpen] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const [copiedTurnId, setCopiedTurnId] = useState<string | null>(null);
  const [feedbackMap, setFeedbackMap] = useState<Record<string, 'like' | 'dislike'>>({});
  const [scrolledAwaySessionId, setScrolledAwaySessionId] = useState<string | null>(null);
  const [limitBySession, setLimitBySession] = useState<Record<string, number>>({});
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);

  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragCounterRef = useRef(0);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const voiceFallbackTimerRef = useRef<number | null>(null);
  const voiceBaseInputRef = useRef<string>('');

  const stopVoiceInput = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore stop errors when already stopped
      }
      recognitionRef.current = null;
    }
    if (voiceFallbackTimerRef.current !== null) {
      window.clearInterval(voiceFallbackTimerRef.current);
      voiceFallbackTimerRef.current = null;
    }
    setIsRecording(false);
    setRecordingSec(0);
  }, []);

  useEffect(() => {
    if (!isRecording) return undefined;
    const tick = window.setInterval(() => {
      setRecordingSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(tick);
  }, [isRecording]);

  useEffect(() => () => stopVoiceInput(), [stopVoiceInput]);

  useEffect(() => {
    if (accessToken) {
      void refreshAvailableModels();
    }
  }, [accessToken, refreshAvailableModels]);

  const startFallbackVoiceDemo = () => {
    stopVoiceInput();
    void message.warning(t('workspace.speechUnavailable'));
  };

  const handleToggleVoice = () => {
    if (!accessToken) {
      openLoginModal();
      return;
    }
    if (isRecording) {
      stopVoiceInput();
      return;
    }

    voiceBaseInputRef.current = inputVal.trim();
    setIsRecording(true);
    setRecordingSec(0);

    const win = window as unknown as {
      SpeechRecognition?: SpeechRecognitionCtor;
      webkitSpeechRecognition?: SpeechRecognitionCtor;
    };
    const SpeechCtor = win.SpeechRecognition ?? win.webkitSpeechRecognition;

    if (!SpeechCtor) {
      startFallbackVoiceDemo();
      return;
    }

    try {
      const rec = new SpeechCtor();
      rec.lang = locale === 'en-US' ? 'en-US' : 'zh-CN';
      rec.continuous = true;
      rec.interimResults = true;

      let receivedText = false;
      rec.onresult = (ev) => {
        let transcript = '';
        for (let i = 0; i < ev.results.length; i += 1) {
          transcript += ev.results[i]?.[0]?.transcript ?? '';
        }
        if (transcript.trim()) {
          receivedText = true;
          const prefix = voiceBaseInputRef.current ? `${voiceBaseInputRef.current} ` : '';
          setInputVal(`${prefix}${transcript}`);
        }
      };
      rec.onerror = () => {
        recognitionRef.current = null;
        if (!receivedText) {
          startFallbackVoiceDemo();
        } else {
          stopVoiceInput();
        }
      };
      rec.onend = () => {
        if (recognitionRef.current === rec) {
          recognitionRef.current = null;
          setIsRecording(false);
          setRecordingSec(0);
          if (receivedText) {
            void message.success(t('workspace.voiceDone'));
          }
        }
      };

      recognitionRef.current = rec;
      rec.start();
    } catch {
      startFallbackVoiceDemo();
    }
  };

  const currentSession = accessToken ? sessions.find((s) => s.id === activeSessionId) ?? null : null;
  const activeBoundDir: BoundLocalDir | null = currentSession
    ? currentSession.boundLocalDir ?? null
    : draftLocalDir;

  const handleDirSelected = (dir: BoundLocalDir) => {
    if (currentSession) {
      bindSessionLocalDir(currentSession.id, dir);
    } else {
      setDraftLocalDir(dir);
    }
    setDirPickerOpen(false);
    void message.success(`${t('workspace.dirBoundSuccess')}: ${dir.path}`);
  };

  const handleClearBoundDir = () => {
    if (currentSession) {
      bindSessionLocalDir(currentSession.id, null);
    } else {
      setDraftLocalDir(null);
    }
  };

  const handleCopyText = (turnId: string, text: string) => {
    void navigator.clipboard?.writeText(text);
    setCopiedTurnId(turnId);
    void message.success(t('common.copied'));
    window.setTimeout(() => {
      setCopiedTurnId((prev) => (prev === turnId ? null : prev));
    }, 1500);
  };

  const handleShareTurn = (text: string) => {
    const snippet = text.length > 260 ? `${text.slice(0, 260)}…` : text;
    void navigator.clipboard?.writeText(snippet);
    void message.success(t('workspace.sharedCopied'));
  };

  const handleToggleFeedback = (turnId: string, kind: 'like' | 'dislike') => {
    setFeedbackMap((prev) => {
      const next = { ...prev };
      if (next[turnId] === kind) {
        delete next[turnId];
      } else {
        next[turnId] = kind;
        void message.success(t('workspace.feedbackThanks'));
      }
      return next;
    });
  };

  const previewDeliverable = useCallback(
    (doc: DeliverableRef) => {
      const matched = dossiers.find(
        (d) =>
          d.id === doc.id ||
          d.id === doc.archivedDossierId ||
          (Boolean(doc.fileId) && d.fileId === doc.fileId),
      );
      openFilePreview({
        id: doc.id,
        fileId: doc.fileId ?? matched?.fileId,
        archivedDossierId: doc.archivedDossierId ?? matched?.id,
        canArchive: true,
        fileName: L(locale, doc.fileName),
        ext: doc.ext,
        sizeLabel: doc.sizeLabel,
        signedUrl: doc.signedUrl ?? matched?.signedUrl,
        projectName: matched ? L(locale, matched.projectName) : undefined,
        createdAt: matched?.createdAt,
        storageDriver: matched?.storageDriver ?? 'local',
        sessionId: matched?.sessionId ?? activeSessionId ?? undefined,
      });
    },
    [activeSessionId, dossiers, locale, openFilePreview],
  );

  const previewAttachment = useCallback(
    (att: TurnAttachmentItem) => {
      openFilePreview({
        id: att.fileId || att.path || att.name,
        fileId: att.fileId,
        sandboxPath: att.path,
        canArchive: true,
        fileName: att.name,
        ext: att.ext,
        sizeLabel: att.sizeLabel,
        signedUrl: att.signedUrl,
        storageDriver: att.fileId ? 'local' : 'sandbox',
        sessionId: activeSessionId ?? undefined,
      });
    },
    [activeSessionId, openFilePreview],
  );

  const previewProducedFile = useCallback(
    (pf: ProducedFileItem) => {
      openFilePreview({
        id: pf.path,
        sandboxPath: pf.path,
        canArchive: true,
        fileName: pf.name,
        ext: pf.ext,
        sizeLabel: pf.sizeLabel,
        signedUrl: pf.signedUrl,
        storageDriver: 'sandbox',
        sessionId: activeSessionId ?? undefined,
      });
    },
    [activeSessionId, openFilePreview],
  );

  // Tier 1 pure sandbox upload: streams straight into Runbox `files/` without polluting `upload_files` or `dossier_files`
  const uploadFilesToWorkspace = useCallback(
    async (rawFiles: File[]) => {
      if (rawFiles.length === 0) return;
      if (!accessToken) {
        openLoginModal();
        return;
      }
      const placeholders: AttachedItem[] = rawFiles.map((f, idx) => ({
        key: `att_${Date.now()}_${idx}_${f.name}`,
        name: f.name,
        byte: f.size,
        uploading: true,
      }));
      setAttachments((prev) => [...prev, ...placeholders]);

      await Promise.all(
        rawFiles.map(async (f, idx) => {
          const itemKey = placeholders[idx].key;
          try {
            const res = await hubApi.uploadSandboxFile(accessToken, f, tenantId);
            const uploaded: TurnAttachmentItem = {
              path: res.path,
              name: res.name,
              ext: res.ext,
              mimeType: res.mime_type,
              sizeBytes: res.size_bytes,
              sizeLabel: res.size_label,
              signedUrl: res.signed_url,
            };
            setAttachments((prev) =>
              prev.map((a) => (a.key === itemKey ? { ...a, uploading: false, uploaded } : a)),
            );
          } catch (err) {
            setAttachments((prev) => prev.filter((a) => a.key !== itemKey));
            const detail = err instanceof Error ? err.message : '';
            void message.error(
              detail ? `${t('workspace.uploadFailed')}: ${detail}` : t('workspace.uploadFailed'),
            );
          }
        }),
      );
    },
    [accessToken, message, openLoginModal, t, tenantId],
  );

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const copied = Array.from(files);
    e.target.value = '';
    void uploadFilesToWorkspace(copied);
  };

  const buildArrearsOption = useCallback(
    (p: ChartCssPalette) => ({
      tooltip: {
        trigger: 'axis' as const,
        backgroundColor: p.bgElevated,
        borderColor: p.border,
        textStyle: { color: p.text },
      },
      legend: {
        top: 0,
        data:
          locale === 'en-US'
            ? ['Overdue (CNY 10k)', 'Projected Recovery Rate (%)']
            : ['分月欠费余额 (万元)', '预计收缴率修复曲线 (%)'],
        textStyle: { color: p.textSecondary, fontSize: 12 },
      },
      grid: { left: 48, right: 48, top: 40, bottom: 24 },
      xAxis: {
        type: 'category' as const,
        data: ['2026-09', '2026-10', '2026-11 (Alert)', '2026-12 (Est)'],
        axisLabel: { color: p.textSecondary, margin: 10 },
        axisLine: { lineStyle: { color: p.border } },
      },
      yAxis: [
        {
          type: 'value' as const,
          name: '¥10k',
          axisLabel: { color: p.textSecondary },
          splitLine: { lineStyle: { color: p.border, type: 'dashed' as const } },
        },
        {
          type: 'value' as const,
          name: '%',
          min: 60,
          max: 100,
          axisLabel: { color: p.textSecondary },
          splitLine: { show: false },
        },
      ],
      series: [
        {
          name: locale === 'en-US' ? 'Overdue (CNY 10k)' : '分月欠费余额 (万元)',
          type: 'bar' as const,
          barWidth: 24,
          itemStyle: { color: p.primary, borderRadius: [4, 4, 0, 0] },
          data: [22.4, 25.1, 41.82, 13.22],
        },
        {
          name: locale === 'en-US' ? 'Projected Recovery Rate (%)' : '预计收缴率修复曲线 (%)',
          type: 'line' as const,
          yAxisIndex: 1,
          smooth: true,
          symbolSize: 6,
          lineStyle: { width: 2 },
          itemStyle: { color: p.success },
          data: [86.2, 84.1, 72.4, 86.8],
        },
      ],
    }),
    [locale],
  );

  const buildBidSensitivityOption = useCallback(
    (p: ChartCssPalette) => ({
      tooltip: {
        trigger: 'axis' as const,
        backgroundColor: p.bgElevated,
        borderColor: p.border,
        textStyle: { color: p.text },
      },
      grid: { left: 52, right: 24, top: 26, bottom: 26 },
      xAxis: {
        type: 'category' as const,
        data: ['75%', '78.6% (Break-Even)', '82%', '85%', '88% (Target)', '92%'],
        axisLabel: { color: p.textSecondary },
        axisLine: { lineStyle: { color: p.border } },
      },
      yAxis: {
        type: 'value' as const,
        name: locale === 'en-US' ? 'Net Profit (CNY 10k)' : '年净利润 (万元)',
        axisLabel: { color: p.textSecondary },
        splitLine: { lineStyle: { color: p.border, type: 'dashed' as const } },
      },
      series: [
        {
          type: 'line' as const,
          smooth: true,
          symbolSize: 6,
          lineStyle: { width: 2 },
          areaStyle: { opacity: 0.08 },
          itemStyle: { color: p.primary },
          data: [-32.8, 0, 31.4, 58.9, 86.45, 123.2],
        },
      ],
    }),
    [locale],
  );

  const handleSubmit = (raw?: string) => {
    const baseText = (raw ?? inputVal).trim();
    const isPromptShortcut = raw !== undefined;
    if ((!baseText && (isPromptShortcut || attachments.length === 0)) || isStreaming) return;
    if (!accessToken) {
      openLoginModal();
      return;
    }
    if (!isPromptShortcut && attachments.some((a) => a.uploading)) {
      void message.info(t('workspace.uploadingFiles'));
      return;
    }
    const readyAttachments = isPromptShortcut
      ? []
      : attachments.flatMap((a) => (a.uploaded ? [a.uploaded] : []));
    const finalPrompt = baseText || t('workspace.analyzeAttachedPrompt');
    setScrolledAwaySessionId(null);
    sendInteractivePrompt(finalPrompt, readyAttachments);
    window.requestAnimationFrame(() => {
      if (scrollerRef.current) {
        scrollerRef.current.scrollTop = 0;
      }
    });
    setInputVal('');
    if (!isPromptShortcut) {
      setAttachments([]);
    }
  };

  useEffect(() => {
    if (scrollerRef.current) {
      scrollerRef.current.scrollTop = 0;
    }
  }, [activeSessionId]);

  const atBottom = scrolledAwaySessionId !== activeSessionId;
  const renderLimit = limitBySession[activeSessionId ?? ''] ?? 12;

  // Group turns into chronological rounds (1 user message + its assistant output), then reverse
  // so DOM index 0 sits at the visual bottom of `.dsh-chat-scroller` (`flex-direction: column-reverse`).
  const reversedRounds = useMemo(() => {
    if (!currentSession) return [];
    type SessionTurn = RichSession['turns'][number];
    interface TurnRound {
      key: string;
      turns: SessionTurn[];
      isLatest: boolean;
    }
    const built: TurnRound[] = [];
    for (const turn of currentSession.turns) {
      const last = built[built.length - 1];
      if (turn.role === 'user' || !last) {
        built.push({ key: turn.id, turns: [turn], isLatest: false });
      } else {
        last.turns.push(turn);
      }
    }
    if (built.length === 0) {
      built.push({ key: '__live__', turns: [], isLatest: true });
    } else {
      built[built.length - 1].isLatest = true;
    }
    return built.reverse();
  }, [currentSession]);

  const displayRounds = useMemo(
    () => reversedRounds.slice(0, renderLimit),
    [reversedRounds, renderLimit],
  );

  const handleTimelineScroll = useCallback(() => {
    const el = scrollerRef.current;
    if (!el || !activeSessionId) return;
    const dist = Math.abs(el.scrollTop);
    if (dist > 140) {
      setScrolledAwaySessionId(activeSessionId);
    } else if (dist < 60) {
      setScrolledAwaySessionId((prev) => (prev === activeSessionId ? null : prev));
    }
    const maxScroll = el.scrollHeight - el.clientHeight;
    if (reversedRounds.length > renderLimit && maxScroll > 0 && dist > maxScroll - 120) {
      setLimitBySession((prev) => ({
        ...prev,
        [activeSessionId]: (prev[activeSessionId] ?? 12) + 12,
      }));
    }
  }, [activeSessionId, renderLimit, reversedRounds.length]);

  const jumpToBottom = useCallback(() => {
    setScrolledAwaySessionId(null);
    scrollerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const iconForSource = (kind: ToolCallStep['sourceKind']) => {
    if (kind === 'desktop_local') return <DesktopOutlined />;
    if (kind === 'cloud_calc') return <CalculatorOutlined />;
    return <CloudServerOutlined />;
  };

  const labelForSource = (kind: ToolCallStep['sourceKind']) => {
    if (kind === 'desktop_local') return t('workspace.sourceDesktopLocal');
    if (kind === 'cloud_calc') return t('workspace.sourceCloudCalc');
    return t('workspace.sourceRemoteMcp');
  };

  const sessionTraces = useMemo(() => {
    if (!currentSession) return [];
    return currentSession.turns.flatMap((turn) => turn.thoughtSteps ?? []);
  }, [currentSession]);

  const sessionArtifacts = useMemo(() => {
    if (!currentSession) return [];
    return currentSession.turns.flatMap((turn) => turn.deliverables ?? []);
  }, [currentSession]);

  const sessionWorkspaceFiles = useMemo(() => {
    if (!currentSession) return [];
    interface WsFileEntry {
      id: string;
      path: string;
      fileId?: string;
      fileName: string;
      ext: string;
      sizeLabel: string;
      signedUrl?: string;
      createdAt: string;
    }
    const byPath = new Map<string, WsFileEntry>();
    for (const turn of currentSession.turns) {
      const stamp = turn.createdAt ?? currentSession.updatedAt;
      for (const att of turn.attachments ?? []) {
        const key = att.path || att.fileId || att.name;
        byPath.set(key, {
          id: key,
          path: att.path ?? '',
          fileId: att.fileId,
          fileName: att.name,
          ext: att.ext,
          sizeLabel: att.sizeLabel,
          signedUrl: att.signedUrl,
          createdAt: stamp,
        });
      }
      for (const st of turn.thoughtSteps ?? []) {
        for (const pf of st.producedFiles ?? []) {
          if (!pf.path) continue;
          byPath.set(pf.path, {
            id: pf.path,
            path: pf.path,
            fileName: pf.name,
            ext: pf.ext,
            sizeLabel: pf.sizeLabel,
            signedUrl: pf.signedUrl,
            createdAt: stamp,
          });
        }
      }
    }
    return Array.from(byPath.values());
  }, [currentSession]);

  // Clean single-tier composer (Fig. 2): [+] (Upload to Sandbox / Link Local Dir) + [Perm] ... [Model] [Send]
  const renderSender = () => {
    const linkDirDisabled = !pcBridgeOnline;
    const hasHeaderContent = attachments.length > 0 || Boolean(activeBoundDir);
    const hasUploadingAttachment = attachments.some((a) => a.uploading);

    return (
      <>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.tsv,.ppt,.pptx,.png,.jpg,.jpeg,.webp,.gif,.svg,.txt,.md,.json,.py,.js,.ts,.sql,.yaml,.yml,.html,.xml"
          style={{ display: 'none' }}
          onChange={handleFileChange}
        />

        <div className="dsh-composer-box">
          <Sender
            className="dsh-sender"
            value={inputVal}
            loading={isStreaming}
            autoSize={{ minRows: 2, maxRows: 6 }}
            placeholder={
              isRecording ? t('workspace.voiceListening') : t('workspace.composerPlaceholder')
            }
            onChange={(v) => setInputVal(v)}
            onPasteFile={(files) => void uploadFilesToWorkspace(Array.from(files))}
            onSubmit={() => handleSubmit()}
            onCancel={() => stopStreaming()}
            suffix={false}
            header={
              <Sender.Header
                open={hasHeaderContent}
                closable={false}
                styles={{ content: { padding: '8px 12px' } }}
              >
                <Flex vertical gap={8}>
                  {activeBoundDir && (
                    <Flex align="center" gap={6} wrap>
                      <Tag
                        icon={<DesktopOutlined />}
                        color="processing"
                        closable
                        onClose={(e) => {
                          e.stopPropagation();
                          handleClearBoundDir();
                        }}
                        style={{
                          marginInlineEnd: 0,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                          cursor: pcBridgeOnline ? 'pointer' : 'default',
                        }}
                        onClick={() => {
                          if (pcBridgeOnline) setDirPickerOpen(true);
                        }}
                      >
                        <span>
                          {L(locale, activeBoundDir.deviceName).split('(')[0].trim()} · {activeBoundDir.path}
                        </span>
                      </Tag>
                    </Flex>
                  )}

                  {attachments.length > 0 && (
                    <FileCard.List
                      size="small"
                      removable
                      items={attachments.map((att) => ({
                        key: att.key,
                        name: att.name,
                        byte: att.byte,
                        loading: att.uploading,
                        icon: presetIconForExt(
                          att.uploaded?.ext ?? att.name.split('.').pop() ?? '',
                        ),
                        onClick: () => {
                          if (att.uploaded) {
                            previewAttachment(att.uploaded);
                          }
                        },
                      }))}
                      onRemove={(item) =>
                        setAttachments((prev) => prev.filter((a) => a.key !== String(item.key)))
                      }
                    />
                  )}
                </Flex>
              </Sender.Header>
            }
            footer={(_, { components: { SendButton, LoadingButton } }) => (
              <Flex align="center" justify="space-between" gap={8}>
                <Flex align="center" gap={4}>
                  <Dropdown
                    trigger={['click']}
                    placement="topLeft"
                    menu={{
                      items: [
                        {
                          key: 'upload_sandbox',
                          icon: <UploadOutlined />,
                          label: t('workspace.uploadLocalFiles'),
                          onClick: () => {
                            if (!accessToken) {
                              openLoginModal();
                              return;
                            }
                            fileInputRef.current?.click();
                          },
                        },
                        {
                          key: 'link_local_dir',
                          icon: <FolderOpenOutlined />,
                          disabled: linkDirDisabled,
                          label: (
                            <Flex align="center" justify="space-between" gap={16} style={{ minWidth: 168 }}>
                              <span>{t('workspace.linkLocalDir')}</span>
                              {!pcBridgeOnline && (
                                <Typography.Text type="secondary" style={{ fontSize: 11.5 }}>
                                  {t('workspace.pcOfflineBadge')}
                                </Typography.Text>
                              )}
                            </Flex>
                          ),
                          onClick: () => {
                            if (!accessToken) {
                              openLoginModal();
                              return;
                            }
                            setDirPickerOpen(true);
                          },
                        },
                      ],
                    }}
                  >
                    <Button
                      type="text"
                      shape="circle"
                      size="small"
                      title={t('workspace.uploadPlusTip')}
                      aria-label={t('workspace.uploadPlusTip')}
                      icon={<PlusOutlined style={{ fontSize: 15 }} />}
                      onMouseDown={(e) => e.stopPropagation()}
                    />
                  </Dropdown>

                  <Select
                    size="small"
                    variant="borderless"
                    value={permMode}
                    popupMatchSelectWidth={false}
                    style={{ fontSize: 12.5 }}
                    prefix={<SafetyOutlined style={{ color: 'var(--ant-color-text-secondary)', fontSize: 13 }} />}
                    onChange={setPermMode}
                    options={[
                      { value: 'workspace_edit', label: t('workspace.permWorkspaceEdit') },
                      { value: 'confirm', label: t('workspace.permDefaultConfirm') },
                      { value: 'readonly', label: t('workspace.permReadOnly') },
                    ]}
                  />
                </Flex>

                <Flex align="center" gap={6}>
                  <Select
                    size="small"
                    variant="borderless"
                    value={selectedModel || undefined}
                    placeholder={t('workspace.noModelConfigured')}
                    popupMatchSelectWidth={false}
                    onChange={setSelectedModel}
                    options={availableModels.map((m) => ({
                      value: m.modelCode,
                      label: m.displayName || m.modelCode,
                    }))}
                  />

                  <Tooltip title={isRecording ? t('workspace.voiceStop') : t('workspace.voiceInput')}>
                    <Button
                      type={isRecording ? 'primary' : 'text'}
                      danger={isRecording}
                      shape={isRecording ? 'round' : 'circle'}
                      size="small"
                      disabled={isStreaming}
                      className={isRecording ? 'dsh-voice-btn is-recording' : 'dsh-voice-btn'}
                      aria-label={isRecording ? t('workspace.voiceStop') : t('workspace.voiceInput')}
                      icon={isRecording ? <AudioFilled /> : <AudioOutlined style={{ fontSize: 15 }} />}
                      onClick={handleToggleVoice}
                    >
                      {isRecording ? (
                        <span className="tabular-nums" style={{ fontSize: 12 }}>
                          {Math.floor(recordingSec / 60)}:{String(recordingSec % 60).padStart(2, '0')}
                        </span>
                      ) : null}
                    </Button>
                  </Tooltip>

                  {isStreaming ? (
                    <LoadingButton />
                  ) : (
                    <SendButton
                      type="primary"
                      shape="circle"
                      disabled={
                        hasUploadingAttachment || (!inputVal.trim() && attachments.length === 0)
                      }
                    />
                  )}
                </Flex>
              </Flex>
            )}
          />
        </div>
      </>
    );
  };

  const handleStageDragEnter = (e: DragEvent<HTMLDivElement>) => {
    if (!Array.from(e.dataTransfer.types).includes('Files')) return;
    e.preventDefault();
    dragCounterRef.current += 1;
    setIsDraggingFiles(true);
  };

  const handleStageDragOver = (e: DragEvent<HTMLDivElement>) => {
    if (!Array.from(e.dataTransfer.types).includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };

  const handleStageDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (!Array.from(e.dataTransfer.types).includes('Files')) return;
    e.preventDefault();
    dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
    if (dragCounterRef.current === 0) {
      setIsDraggingFiles(false);
    }
  };

  const handleStageDrop = (e: DragEvent<HTMLDivElement>) => {
    if (!Array.from(e.dataTransfer.types).includes('Files')) return;
    e.preventDefault();
    dragCounterRef.current = 0;
    setIsDraggingFiles(false);
    const dropped = Array.from(e.dataTransfer.files ?? []);
    if (dropped.length > 0) {
      void uploadFilesToWorkspace(dropped);
    }
  };

  const dropOverlayNode = isDraggingFiles ? (
    <div className="dsh-drop-overlay">
      <UploadOutlined style={{ fontSize: 28 }} />
      <span>{t('workspace.dropFilesHint')}</span>
    </div>
  ) : null;

  // 1) Hero Blank Phase (Executive WorkBuddy Welcome Canvas: Group Pill -> Headline & Subtitle -> Elevated Composer -> 2x2 Scenario Cards)
  if (!currentSession) {
    const activeDraftProject =
      projects.find((p) => p.id === selectedProjectId) ?? projects.find((p) => p.isDefault) ?? null;

    const promptItems = [
      {
        key: 'p1',
        toneClass: 'is-primary',
        icon: <CalculatorOutlined />,
        label: t('workspace.prompt1Title'),
        description: t('workspace.prompt1Desc'),
      },
      {
        key: 'p2',
        toneClass: 'is-warning',
        icon: <ThunderboltOutlined />,
        label: t('workspace.prompt2Title'),
        description: t('workspace.prompt2Desc'),
      },
      {
        key: 'p3',
        toneClass: 'is-info',
        icon: <DesktopOutlined />,
        label: t('workspace.prompt3Title'),
        description: t('workspace.prompt3Desc'),
      },
      {
        key: 'p4',
        toneClass: 'is-success',
        icon: <FundProjectionScreenOutlined />,
        label: t('workspace.prompt4Title'),
        description: t('workspace.prompt4Desc'),
      },
    ];

    return (
      <div
        className="dsh-hero-stage"
        onDragEnter={handleStageDragEnter}
        onDragOver={handleStageDragOver}
        onDragLeave={handleStageDragLeave}
        onDrop={handleStageDrop}
      >
        {dropOverlayNode}
        <div className="dsh-hero-inner">
          <button
            type="button"
            className="dsh-hero-scope-pill"
            onClick={() => {
              if (!accessToken) {
                openLoginModal();
                return;
              }
              if (activeDraftProject && !activeDraftProject.isDefault) {
                openEditGroupModal(activeDraftProject.id);
              } else {
                openNewGroupModal();
              }
            }}
          >
            <FolderOpenOutlined style={{ fontSize: 12.5 }} />
            <span>
              {activeDraftProject ? L(locale, activeDraftProject.name) : t('workspace.allProjects')}
            </span>
            {activeDraftProject?.localMountPath && (
              <Tooltip title={`${t('workspace.localMountedBadge')}: ${activeDraftProject.localMountPath}`}>
                <LaptopOutlined style={{ fontSize: 12, color: 'var(--ant-color-primary)' }} />
              </Tooltip>
            )}
          </button>

          <Flex align="center" justify="center" gap={12} style={{ marginBottom: 8 }}>
            <AetherLogo size={30} />
            <Typography.Title
              level={2}
              style={{ margin: 0, fontSize: 28, fontWeight: 600, letterSpacing: '-0.02em' }}
            >
              {t('workspace.heroTitle')}
            </Typography.Title>
          </Flex>

          <Typography.Paragraph
            type="secondary"
            style={{
              margin: '0 0 24px',
              maxWidth: 640,
              textAlign: 'center',
              fontSize: 13.5,
              lineHeight: 1.6,
            }}
          >
            {t('workspace.heroSubtitle')}
          </Typography.Paragraph>

          <div style={{ width: '100%' }}>{renderSender()}</div>

          <div className="dsh-hero-grid">
            {promptItems.map((it) => (
              <WorkspacePromptCard
                key={it.key}
                icon={it.icon}
                toneClass={it.toneClass}
                label={it.label}
                description={it.description}
                onClick={() => handleSubmit(it.description)}
              />
            ))}
          </div>
        </div>

        <RemoteDirPickerModal
          open={dirPickerOpen}
          initialPath={activeBoundDir?.path}
          onCancel={() => setDirPickerOpen(false)}
          onSelect={handleDirSelected}
        />
      </div>
    );
  }

  // 2) Execution Trace Tab: Full-width minimalist list matching Artifacts view
  if (activeViewTab === 'trace') {
    return (
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', width: '100%', padding: '16px 28px 24px' }}>
        {sessionTraces.length === 0 ? (
          <Empty description={t('workspace.noTracesInSession')} style={{ marginTop: 64 }} />
        ) : (
          <div className="dsh-trace-list">
            <div className="dsh-trace-list-head">
              <span>{t('workspace.traceColStep')}</span>
              <span>{t('workspace.traceColDetail')}</span>
              <span>{t('workspace.traceColSource')}</span>
              <span>{t('workspace.traceColTool')}</span>
              <span style={{ textAlign: 'right' }}>{t('workspace.traceColDuration')}</span>
            </div>
            <div>
              {sessionTraces.map((st) => (
                <div key={st.key} className="dsh-trace-row">
                  <div className="dsh-file-name-cell">
                    <span className={`dsh-trace-badge is-${st.sourceKind}`}>
                      {iconForSource(st.sourceKind)}
                    </span>
                    <span className="dsh-file-name" title={L(locale, st.title)}>
                      {L(locale, st.title)}
                    </span>
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <span className="dsh-file-meta" title={L(locale, st.detail)}>
                      {L(locale, st.detail)}
                    </span>
                    {st.producedFiles && st.producedFiles.length > 0 && (
                      <Flex align="center" gap={6} wrap style={{ marginTop: 6 }}>
                        {st.producedFiles.map((pf) => (
                          <Tag
                            key={pf.path}
                            icon={<FileTextOutlined />}
                            color="processing"
                            style={{ marginInlineEnd: 0, cursor: 'pointer', fontSize: 11.5 }}
                            onClick={() => previewProducedFile(pf)}
                          >
                            {pf.name} · {pf.sizeLabel}
                          </Tag>
                        ))}
                      </Flex>
                    )}
                  </div>
                  <span className="dsh-file-meta">{labelForSource(st.sourceKind)}</span>
                  <span className="dsh-trace-tool-code" title={st.toolName}>
                    {st.toolName}
                  </span>
                  <span className="dsh-file-meta tabular-nums" style={{ textAlign: 'right' }}>
                    {st.durationMs}ms
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  // 3) Workspace Files Tab: Two-tier view — (1) Formal Deliverables + (2) Sandbox Inputs & Intermediate Files
  if (activeViewTab === 'artifacts') {
    const deliverableItems = sessionArtifacts.map((doc) => {
      const matchedDossier = dossiers.find(
        (d) =>
          d.id === doc.id ||
          d.id === doc.archivedDossierId ||
          (Boolean(doc.fileId) && d.fileId === doc.fileId),
      );
      const locationLabel = matchedDossier
        ? matchedDossier.storageDriver === 'cos'
          ? t('dossierPage.locCos')
          : t('dossierPage.locLocal')
        : t('dossierPage.locLocal');
      return {
        id: doc.id,
        fileName: L(locale, doc.fileName),
        ext: doc.ext,
        sizeLabel: doc.sizeLabel,
        locationLabel,
        createdAt: matchedDossier?.createdAt ?? currentSession.updatedAt,
        canArchive: true,
        archived: Boolean(doc.archivedDossierId || matchedDossier),
      };
    });

    const processItems = sessionWorkspaceFiles.map((wf) => ({
      id: wf.id,
      fileName: wf.fileName,
      ext: wf.ext,
      sizeLabel: wf.sizeLabel,
      locationLabel: wf.path ? `${t('workspace.locSandbox')} · ${wf.path}` : t('workspace.locSandbox'),
      createdAt: wf.createdAt,
      canArchive: true,
      archived: Boolean(wf.fileId && dossiers.some((d) => d.fileId === wf.fileId)),
    }));

    const triggerDownloadUrl = (signedUrl: string | undefined, fileName: string) => {
      if (!signedUrl) {
        void message.warning(t('dossierPage.noPreviewHint'));
        return;
      }
      const sep = signedUrl.includes('?') ? '&' : '?';
      const a = document.createElement('a');
      a.href = `${signedUrl}${sep}disposition=attachment`;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    };

    return (
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', width: '100%', padding: '16px 28px 24px' }}>
        {deliverableItems.length === 0 && processItems.length === 0 ? (
          <Empty description={t('workspace.noArtifactsInSession')} style={{ marginTop: 64 }} />
        ) : (
          <Flex vertical gap={24}>
            {deliverableItems.length > 0 && (
              <div>
                <Flex align="baseline" gap={10} style={{ marginBottom: 10 }}>
                  <Typography.Text strong style={{ fontSize: 13.5 }}>
                    {t('workspace.sectionDeliverables')} ({deliverableItems.length})
                  </Typography.Text>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    {t('workspace.sectionDeliverablesHint')}
                  </Typography.Text>
                </Flex>
                <ArtifactFileList
                  items={deliverableItems}
                  onPreview={(item) => {
                    const doc = sessionArtifacts.find((d) => d.id === item.id);
                    if (doc) previewDeliverable(doc);
                  }}
                  onDownload={(item) => {
                    const doc = sessionArtifacts.find((d) => d.id === item.id);
                    const matched = dossiers.find(
                      (d) => d.id === item.id || (Boolean(doc?.fileId) && d.fileId === doc?.fileId),
                    );
                    triggerDownloadUrl(doc?.signedUrl ?? matched?.signedUrl, item.fileName);
                  }}
                  onArchive={(item) => {
                    const doc = sessionArtifacts.find((d) => d.id === item.id);
                    if (!doc?.fileId) return;
                    void archiveFileToDossier({
                      fileId: doc.fileId,
                      fileName: item.fileName,
                      sessionId: currentSession.id,
                    })
                      .then((created) => {
                        if (created) void message.success(t('workspace.archiveSuccess'));
                      })
                      .catch((err: unknown) => {
                        void message.error(
                          err instanceof Error ? err.message : t('workspace.uploadFailed'),
                        );
                      });
                  }}
                />
              </div>
            )}

            {processItems.length > 0 && (
              <div>
                <Flex align="baseline" gap={10} style={{ marginBottom: 10 }}>
                  <Typography.Text strong style={{ fontSize: 13.5 }}>
                    {t('workspace.sectionWorkspaceFiles')} ({processItems.length})
                  </Typography.Text>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    {t('workspace.sectionWorkspaceFilesHint')}
                  </Typography.Text>
                </Flex>
                <ArtifactFileList
                  items={processItems}
                  onPreview={(item) => {
                    const wf = sessionWorkspaceFiles.find((x) => x.id === item.id);
                    if (!wf) return;
                    openFilePreview({
                      id: wf.id,
                      fileId: wf.fileId,
                      sandboxPath: wf.path || undefined,
                      canArchive: true,
                      fileName: wf.fileName,
                      ext: wf.ext,
                      sizeLabel: wf.sizeLabel,
                      signedUrl: wf.signedUrl,
                      storageDriver: wf.fileId ? 'local' : 'sandbox',
                      sessionId: currentSession.id,
                    });
                  }}
                  onDownload={(item) => {
                    const wf = sessionWorkspaceFiles.find((x) => x.id === item.id);
                    triggerDownloadUrl(wf?.signedUrl, item.fileName);
                  }}
                  onArchive={(item) => {
                    const wf = sessionWorkspaceFiles.find((x) => x.id === item.id);
                    if (!wf) return;
                    void archiveFileToDossier({
                      fileId: wf.fileId,
                      sandboxPath: wf.path || undefined,
                      fileName: wf.fileName,
                      sessionId: currentSession.id,
                    })
                      .then((created) => {
                        if (created) void message.success(t('workspace.archiveSuccess'));
                      })
                      .catch((err: unknown) => {
                        void message.error(
                          err instanceof Error ? err.message : t('workspace.uploadFailed'),
                        );
                      });
                  }}
                />
              </div>
            )}
          </Flex>
        )}
      </div>
    );
  }

  // 4) Active Conversation Tab: Reverse-ordered TurnRounds (`flex-direction: column-reverse`, scrollTop=0 = bottom)
  const fallbackClock = currentSession.updatedAt.split(' ')[1] ?? '';

  const renderTurnNode = (turn: RichSession['turns'][number]) => {
    const plainText = L(locale, turn.markdown);
    const clockStr = turn.createdAt ?? fallbackClock;
    const isCopied = copiedTurnId === turn.id;

    if (turn.role === 'user') {
      return (
        <div key={turn.id} className="dsh-msg-turn dsh-msg-turn--user">
          {turn.attachments && turn.attachments.length > 0 && (
            <div
              style={{
                display: 'flex',
                justifyContent: 'flex-end',
                marginBottom: plainText ? 8 : 0,
              }}
            >
              <FileCard.List
                size="small"
                overflow="wrap"
                items={turn.attachments.map((att) => ({
                  key: att.fileId || att.path,
                  name: att.name,
                  icon: presetIconForExt(att.ext),
                  description: `${att.ext.toUpperCase()} · ${att.sizeLabel}`,
                  onClick: () => previewAttachment(att),
                }))}
              />
            </div>
          )}
          {plainText && <div className="dsh-user-bubble">{plainText}</div>}
          <div className="dsh-msg-actions dsh-msg-actions--end">
            {clockStr && <span className="dsh-msg-meta">{clockStr}</span>}
            <Tooltip title={t('workspace.copyMessage')}>
              <button
                type="button"
                className={`dsh-msg-action-btn${isCopied ? ' is-active' : ''}`}
                aria-label={t('workspace.copyMessage')}
                onClick={() => handleCopyText(turn.id, plainText)}
              >
                {isCopied ? <CheckOutlined /> : <CopyOutlined />}
              </button>
            </Tooltip>
          </div>
        </div>
      );
    }

    const fb = feedbackMap[turn.id];
    const tokenStr = turn.tokenLabel;
    const fallbackBlocks: TurnTimelineBlock[] = [];
    if (!turn.blocks || turn.blocks.length === 0) {
      if (Boolean(turn.thinkingText) || (turn.thoughtSteps && turn.thoughtSteps.length > 0)) {
        const entries: ProcessEntry[] = [];
        if (turn.thinkingText) {
          entries.push({
            key: `rs_${turn.id}`,
            kind: 'thinking',
            text: turn.thinkingText,
            durationMs: turn.thinkingMs,
            done: true,
          });
        }
        for (const st of turn.thoughtSteps ?? []) {
          entries.push({ key: st.key, kind: 'tool', step: st });
        }
        fallbackBlocks.push({ key: `proc_${turn.id}`, kind: 'process', entries });
      }
      if (plainText) {
        fallbackBlocks.push({ key: `txt_${turn.id}`, kind: 'text', markdown: plainText, done: true });
      }
    }
    const renderBlocks = turn.blocks && turn.blocks.length > 0 ? turn.blocks : fallbackBlocks;

    return (
      <div key={turn.id} className="dsh-msg-turn dsh-msg-turn--assistant">
        <Flex vertical gap={12}>
          {renderBlocks.map((blk) =>
            blk.kind === 'process' ? (
              <ProcessGroupCollapse
                key={blk.key}
                entries={blk.entries}
                locale={locale}
                onPreviewProduced={previewProducedFile}
              />
            ) : (
              <div key={blk.key} className="workspace-markdown">
                <XMarkdown content={blk.markdown} />
              </div>
            ),
          )}

          {turn.chartKind === 'arrears_breakdown' && (
            <div
              style={{
                padding: '14px 14px 8px',
                borderRadius: 8,
                border: '0.5px solid var(--ant-color-border)',
              }}
            >
              <EChart buildOption={buildArrearsOption} height={228} />
            </div>
          )}

          {turn.chartKind === 'bid_sensitivity' && (
            <div
              style={{
                padding: '14px 14px 8px',
                borderRadius: 8,
                border: '0.5px solid var(--ant-color-border)',
              }}
            >
              <EChart buildOption={buildBidSensitivityOption} height={220} />
            </div>
          )}

          {turn.deliverables && turn.deliverables.length > 0 && (
            <FileCard.List
              size="small"
              overflow="wrap"
              items={turn.deliverables.map((doc) => ({
                key: doc.id,
                name: L(locale, doc.fileName),
                icon: presetIconForExt(doc.ext),
                description: `${doc.ext} · ${doc.sizeLabel}`,
                onClick: () => previewDeliverable(doc),
              }))}
            />
          )}
        </Flex>

        {/* Hover-reveal Footer Toolbar: Copy / Like / Dislike / Share / Usage / Time */}
        <div className={`dsh-msg-actions${fb || isCopied ? ' is-pinned' : ''}`}>
          <Tooltip title={t('workspace.copyMessage')}>
            <button
              type="button"
              className={`dsh-msg-action-btn${isCopied ? ' is-active' : ''}`}
              aria-label={t('workspace.copyMessage')}
              onClick={() => handleCopyText(turn.id, plainText)}
            >
              {isCopied ? <CheckOutlined /> : <CopyOutlined />}
            </button>
          </Tooltip>

          <Tooltip title={t('workspace.likeMessage')}>
            <button
              type="button"
              className={`dsh-msg-action-btn${fb === 'like' ? ' is-active' : ''}`}
              aria-label={t('workspace.likeMessage')}
              onClick={() => handleToggleFeedback(turn.id, 'like')}
            >
              {fb === 'like' ? <LikeFilled /> : <LikeOutlined />}
            </button>
          </Tooltip>

          <Tooltip title={t('workspace.dislikeMessage')}>
            <button
              type="button"
              className={`dsh-msg-action-btn${fb === 'dislike' ? ' is-active' : ''}`}
              aria-label={t('workspace.dislikeMessage')}
              onClick={() => handleToggleFeedback(turn.id, 'dislike')}
            >
              {fb === 'dislike' ? <DislikeFilled /> : <DislikeOutlined />}
            </button>
          </Tooltip>

          <Tooltip title={t('workspace.shareMessage')}>
            <button
              type="button"
              className="dsh-msg-action-btn"
              aria-label={t('workspace.shareMessage')}
              onClick={() => handleShareTurn(plainText)}
            >
              <ShareAltOutlined />
            </button>
          </Tooltip>

          {tokenStr && (
            <span className="dsh-msg-meta">
              <DatabaseOutlined style={{ fontSize: 12 }} />
              <span>{t('workspace.tokenUsageLabel', { tokens: tokenStr })}</span>
            </span>
          )}
          {clockStr && <span className="dsh-msg-meta">{clockStr}</span>}
        </div>
      </div>
    );
  };

  return (
    <div
      className="dsh-chat-stage"
      onDragEnter={handleStageDragEnter}
      onDragOver={handleStageDragOver}
      onDragLeave={handleStageDragLeave}
      onDrop={handleStageDrop}
    >
      {dropOverlayNode}
      <div
        ref={scrollerRef}
        className="dsh-chat-scroller"
        onScroll={handleTimelineScroll}
      >
        {/* Bottom flex spacer: grows when short so first message sits cleanly at top; shrinks to 0 when overflowing so scrollTop=0 pins bottom */}
        <div className="dsh-chat-bottom-spacer" />

        {displayRounds.map((round) => (
          <div
            key={round.key}
            className={`dsh-turn-round${round.isLatest ? ' is-visual-bottom' : ''}`}
          >
            {round.turns.map((turn) => renderTurnNode(turn))}
            {round.isLatest && <LiveStreamingTurn locale={locale} />}
          </div>
        ))}
      </div>

      {!atBottom && (
        <div className="dsh-jump-bottom-wrap">
          <button type="button" className="dsh-jump-bottom-btn" onClick={jumpToBottom}>
            <ArrowDownOutlined style={{ fontSize: 11.5 }} />
            <span>{t('workspace.jumpToBottom')}</span>
          </button>
        </div>
      )}

      {/* Fixed Bottom Composer Seat: Pending Action Queue overrides composer until drained */}
      <div className="dsh-composer-seat">
        {currentSession.pendingQueue && currentSession.pendingQueue.length > 0 ? (
          <ComposerActionQueue
            queue={currentSession.pendingQueue}
            locale={locale}
            onApproveConfirm={(actionId, scope) => {
              resolveConfirmAction(
                currentSession.id,
                actionId,
                'approved',
                scope === 'session' ? t('workspace.optApproveSession') : undefined,
                scope === 'session',
              );
              void message.success(t('workspace.approvedTag'));
            }}
            onRejectConfirm={(actionId, note) => {
              resolveConfirmAction(currentSession.id, actionId, 'rejected', note);
              void message.info(t('workspace.rejectedTag'));
            }}
            onSubmitAsk={(actionId, ans) => {
              resolveAskAction(currentSession.id, actionId, ans);
              void message.success(t('workspace.askSubmittedHint'));
            }}
            onSkipAsk={(actionId) => {
              resolveAskAction(currentSession.id, actionId, null);
              void message.info(t('workspace.askSkippedHint'));
            }}
          />
        ) : (
          renderSender()
        )}
        <div style={{ textAlign: 'center', marginTop: 6 }}>
          <Typography.Text type="secondary" style={{ fontSize: 11.5 }}>
            {t('app.aiDisclaimer')}
          </Typography.Text>
        </div>
      </div>

      <RemoteDirPickerModal
        open={dirPickerOpen}
        initialPath={activeBoundDir?.path}
        onCancel={() => setDirPickerOpen(false)}
        onSelect={handleDirSelected}
      />
    </div>
  );
}
