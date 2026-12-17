import { FileCard } from '@ant-design/x';
import { App } from 'antd';
import { useTranslation } from 'react-i18next';
import { useRef } from 'react';
import { careerApi, type ChatAction, type ChatFile, type ChatStep } from '@/api/careerApi';
import { ComposerActionQueue } from '@/components/common/ComposerActionQueue';
import { ProcessGroupCollapse } from '@/components/common/ChatResponse';
import { presetIconForExt } from '@/components/common/fileIcon';
import { useChatStore } from '@/stores/useChatStore';
import { useAuthStore } from '@/stores/useAuthStore';
import type { FileExtKind, PendingActionItem } from '@/types/domain';

const label = (value: string) => ({ zh: value, en: value });

export function ChatFiles({ files, remove }: { files?: ChatFile[]; remove?: (key: string) => void }) {
  const preview = useChatStore(s => s.openFilePreview);
  if (!files?.length) return null;
  return <FileCard.List size="small" removable={!!remove} overflow="wrap" items={files.map(f => ({
    key: f.file_id || f.path!, name: f.name, description: f.size_label, icon: presetIconForExt(f.ext),
    onClick: () => preview({ id: f.file_id || f.path!, fileId: f.file_id, sandboxPath: f.path,
      fileName: f.name, signedUrl: f.signed_url, sizeLabel: f.size_label,
      storageDriver: f.path ? 'sandbox' : undefined, ext: f.ext.toUpperCase() as FileExtKind }),
  }))} onRemove={item => remove?.(String(item.key))} />;
}

export function ChatSteps({ steps, running }: { steps?: ChatStep[]; running?: ChatStep }) {
  const locale = useAuthStore(s => s.locale);
  const { t } = useTranslation();
  const items = running ? [...(steps ?? []), running] : steps;
  if (!items?.length) return null;
  const last = items[items.length - 1];
  const summary = !running && last.exit_code != null
    ? [t('career.dialogue.sandbox_exec'), t(last.failed ? 'career.dialogue.step_error' : 'career.dialogue.step_ok'),
      t('career.dialogue.exitCode') + ' ' + last.exit_code].join(' · ')
    : !running && last.failed ? t('career.dialogue.step_error') : undefined;
  return <ProcessGroupCollapse locale={locale} isStreaming={!!running} summary={summary} steps={items.map((step, i) => {
    const remote = step.code.startsWith('mcp_');
    const status = step === running ? 'running' : step.failed ? 'error' : 'ok';
    return { key: String(i), toolName: step.code, title: label(t('career.dialogue.' + step.code, { defaultValue: step.code })),
      durationMs: step.duration_ms, status, sourceKind: remote ? 'remote_mcp' : 'cloud_calc',
      sourceLabel: label(remote ? 'MCP' : t('career.dialogue.cloudTool')), detail: label(step.exit_code == null ? t('career.dialogue.step_' + status)
        : t('career.dialogue.exitCode') + ' ' + step.exit_code) };
  })} />;
}

function pending(event: ChatAction): PendingActionItem {
  if (event.type === 'ask') {
    const a = event.ask;
    return { id: a.ask_id, kind: 'ask', title: label(a.title), questions: a.questions.map(q => ({
      id: q.id, question: label(q.question), multiSelect: q.multi_select,
      options: q.options.map(o => ({ value: o.value, label: label(o.label) })),
    })) };
  }
  const c = event.confirm;
  return { id: c.ticket_id, kind: 'confirm', ticket: { ticketId: c.ticket_id, targetName: label(c.target_name),
    toolName: c.tool_name, summary: label(c.summary), argsPreview: JSON.stringify(c.arguments, null, 2) || c.args_preview,
    riskLevel: c.risk_level === 'high' ? 'high' : 'medium', status: 'pending' } };
}

export function ChatPrompt({ event, token, tenant, done }: {
  event: ChatAction; token: string; tenant: string; done: () => void;
}) {
  const locale = useAuthStore(s => s.locale);
  const saving = useRef(false);
  const { message } = App.useApp();
  const { t } = useTranslation();
  const action = pending(event);
  async function resolve(body: Record<string, unknown>) {
    if (saving.current) return;
    saving.current = true;
    try {
      await careerApi.resolveAction(token, tenant, action.id, { kind: action.kind, ...body });
      done();
    } catch {
      saving.current = false;
      void message.error(t('common.actionFailed'));
    }
  }
  return <ComposerActionQueue onceOnly queue={[action]} locale={locale}
    onApproveConfirm={() => void resolve({ decision: 'approved' })}
    onRejectConfirm={(_, note) => void resolve({ decision: 'rejected', note })}
    onSubmitAsk={(_, answers) => void resolve({ answers })}
    onSkipAsk={() => void resolve({ cancelled: true })} />;
}
