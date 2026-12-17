import { BulbOutlined, DownOutlined, FileTextOutlined, LoadingOutlined, RightOutlined } from '@ant-design/icons';
import XMarkdown from '@ant-design/x-markdown';
import { Flex, Tag, Typography } from 'antd';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { SupportedLocale } from '@/i18n';
import { L, type ProcessEntry, type ProducedFileItem, type ToolCallStep } from '@/types/domain';

const safeMarkdown = { FORBID_TAGS: ['img', 'svg', 'video', 'audio', 'iframe', 'style'], FORBID_ATTR: ['style', 'srcset'] };

export const AssistantMarkdown = memo(function AssistantMarkdown({ content, streaming = false }: { content: string; streaming?: boolean }) {
  return (
    <div className="workspace-markdown">
      <XMarkdown content={content} escapeRawHtml dompurifyConfig={safeMarkdown}
        streaming={streaming ? { hasNextChunk: true, tail: true } : undefined} />
    </div>
  );
});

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
  summary?: string;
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
export function ProcessGroupCollapse({
  summary,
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
        {summary ?? renderSummaryLabel()}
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
                      {isRunning ? '…' : st.durationMs < 0 ? '' : `${st.durationMs}ms`}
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
