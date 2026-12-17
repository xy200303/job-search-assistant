import {
  ArrowRightOutlined,
  CloseOutlined,
  DownOutlined,
  EditOutlined,
  InfoCircleOutlined,
  LeftOutlined,
  RightOutlined,
} from '@ant-design/icons';
import { Checkbox, Flex, Input, Tooltip, Typography } from 'antd';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { SupportedLocale } from '@/i18n';
import { L, type PendingActionItem } from '@/types/domain';

export interface ComposerActionQueueProps {
  onceOnly?: boolean;
  queue: PendingActionItem[];
  locale: SupportedLocale;
  onApproveConfirm: (actionId: string, scope: 'once' | 'session') => void;
  onRejectConfirm: (actionId: string, note: string) => void;
  onSubmitAsk: (actionId: string, answers: Record<string, string>) => void;
  onSkipAsk: (actionId: string) => void;
}

function summarizeTicketMeta(argsPreview: string, locale: SupportedLocale): string {
  try {
    const obj = JSON.parse(argsPreview) as Record<string, unknown>;
    const parts: string[] = [];
    if (obj.project_code) parts.push(String(obj.project_code));
    if (obj.unit_count !== undefined) {
      parts.push(locale === 'en-US' ? `${String(obj.unit_count)} units` : `${String(obj.unit_count)} 户`);
    }
    if (obj.attach_dossier_id) {
      parts.push(locale === 'en-US' ? `Dossier ${String(obj.attach_dossier_id)}` : `卷宗 ${String(obj.attach_dossier_id)}`);
    }
    if (obj.notify_steward === true) {
      parts.push(locale === 'en-US' ? 'Notify steward' : '自动通知管家');
    }
    return parts.join(' · ');
  } catch {
    return '';
  }
}

/**
 * Unified one-question-per-card bottom interaction panel:
 * - Approval (`confirm`): matches Screenshot 3 (headline + 2 muted context lines + 1/2/3 clean options, no bottom footer)
 * - Single-select (`ask`): matches Screenshot 1 (1/2/✎ + 跳过)
 * - Multi-select (`ask` with multiSelect): matches Screenshot 2 (checkboxes + 跳过/→)
 */
export function ComposerActionQueue({
  onceOnly,
  queue,
  locale,
  onApproveConfirm,
  onRejectConfirm,
  onSubmitAsk,
  onSkipAsk,
}: ComposerActionQueueProps) {
  const { t } = useTranslation();
  const [activeIndex, setActiveIndex] = useState(0);
  const [customActive, setCustomActive] = useState(false);
  const [customText, setCustomText] = useState('');
  const [multiSelected, setMultiSelected] = useState<string[]>([]);
  const [metaExpanded, setMetaExpanded] = useState(false);

  const safeIndex = Math.min(activeIndex, Math.max(0, queue.length - 1));
  const current = queue[safeIndex];

  useEffect(() => {
    setActiveIndex((prev) => Math.min(prev, Math.max(0, queue.length - 1)));
  }, [queue.length]);

  useEffect(() => {
    setCustomActive(false);
    setCustomText('');
    setMultiSelected([]);
    setMetaExpanded(false);
  }, [current?.id]);

  if (!current) return null;

  const canPrev = safeIndex > 0;
  const canNext = safeIndex < queue.length - 1;

  const handleDismiss = () => {
    if (current.kind === 'confirm') {
      onRejectConfirm(current.id, '');
    } else {
      onSkipAsk(current.id);
    }
  };

  const renderPager = (showClose = true) => (
    <div className="dsh-opt-nav">
      {queue.length > 1 && (
        <>
          <button
            type="button"
            className="dsh-opt-nav-btn"
            disabled={!canPrev}
            aria-label={t('workspace.prevItem')}
            onClick={() => setActiveIndex((i) => Math.max(0, i - 1))}
          >
            <LeftOutlined />
          </button>
          <span className="dsh-opt-progress tabular-nums">
            {safeIndex + 1}/{queue.length}
          </span>
          <button
            type="button"
            className="dsh-opt-nav-btn"
            disabled={!canNext}
            aria-label={t('workspace.nextItem')}
            onClick={() => setActiveIndex((i) => Math.min(queue.length - 1, i + 1))}
          >
            <RightOutlined />
          </button>
        </>
      )}
      {showClose && (
        <button
          type="button"
          className="dsh-opt-nav-btn dsh-opt-nav-close"
          aria-label={t('workspace.skipAskBtn')}
          onClick={handleDismiss}
        >
          <CloseOutlined />
        </button>
      )}
    </div>
  );

  // 1) Write-operation approval card (exact match to Screenshot 3)
  if (current.kind === 'confirm') {
    const ticket = current.ticket;
    const metaLine = summarizeTicketMeta(ticket.argsPreview, locale);

    return (
      <div className="dsh-composer-box">
        <div className="dsh-opt-panel">
          <div className="dsh-opt-header" style={{ marginBottom: 8 }}>
            <Typography.Text strong className="dsh-opt-question">
              {t('workspace.confirmNeedReviewTitle')}
            </Typography.Text>
            {renderPager(false)}
          </div>

          <div className="dsh-confirm-context">
            <button
              type="button"
              aria-expanded={metaExpanded}
              className="dsh-confirm-ctx-line is-expandable"
              onClick={() => setMetaExpanded((v) => !v)}
            >
              <span className={`dsh-confirm-ctx-text${metaExpanded ? ' is-open' : ''}`}>
                {t('workspace.confirmTargetPrefix')}
                {L(locale, ticket.targetName)}
                {metaLine ? ` · ${metaLine}` : ''}
              </span>
              <DownOutlined
                className={`dsh-confirm-ctx-chevron${metaExpanded ? ' is-open' : ''}`}
              />
            </button>

            <div className="dsh-confirm-ctx-line">
              <span className={`dsh-confirm-ctx-text${metaExpanded ? ' is-open' : ''}`}>
                {t('workspace.confirmActionPrefix')}
                {L(locale, ticket.summary)}
              </span>
            </div>

            {metaExpanded && ticket.argsPreview && ticket.argsPreview.trim() !== '{}' && (
              <pre
                style={{
                  margin: '4px 0 0',
                  padding: '8px 10px',
                  borderRadius: 8,
                  background: 'var(--ant-color-fill-quaternary)',
                  color: 'var(--ant-color-text-secondary)',
                  fontFamily: 'var(--ant-font-family-code)',
                  fontSize: 11.5,
                  lineHeight: 1.5,
                  whiteSpace: 'pre-wrap',
                  overflowWrap: 'anywhere',
                }}
              >
                {ticket.argsPreview}
              </pre>
            )}
          </div>

          <div className="dsh-opt-list dsh-opt-list--confirm">
            <button
              type="button"
              className="dsh-opt-row is-default"
              onClick={() => onApproveConfirm(current.id, 'once')}
            >
              <span className="dsh-opt-num">1</span>
              <span className="dsh-opt-label">{t('workspace.optApproveOnce')}</span>
              <ArrowRightOutlined className="dsh-opt-arrow" />
            </button>

            {!onceOnly && <button
              type="button"
              className="dsh-opt-row"
              onClick={() => onApproveConfirm(current.id, 'session')}
            >
              <span className="dsh-opt-num">2</span>
              <span className="dsh-opt-label dsh-opt-label--inline">
                <span>{t('workspace.optApproveSession')}</span>
                <Tooltip title={t('workspace.optApproveSessionTip')}>
                  <InfoCircleOutlined
                    className="dsh-opt-info-icon"
                    onClick={(e) => e.stopPropagation()}
                  />
                </Tooltip>
              </span>
              <ArrowRightOutlined className="dsh-opt-arrow" />
            </button>}

            <button
              type="button"
              className="dsh-opt-row"
              onClick={() => onRejectConfirm(current.id, '')}
            >
              <span className="dsh-opt-num">{onceOnly ? 2 : 3}</span>
              <span className="dsh-opt-label">{t('workspace.optRejectSimple')}</span>
              <ArrowRightOutlined className="dsh-opt-arrow" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  const question = current.questions[0];
  if (!question) return null;

  // 2) Multi-select Question Card (exact match to Screenshot 2)
  if (question.multiSelect) {
    const toggleMulti = (val: string) => {
      setMultiSelected((prev) =>
        prev.includes(val) ? prev.filter((item) => item !== val) : [...prev, val],
      );
    };

    const customChecked = customActive || customText.trim().length > 0;
    const totalPicked = multiSelected.length + (customText.trim() ? 1 : 0);

    const handleSubmitMulti = () => {
      const merged = [...multiSelected];
      if (customText.trim()) merged.push(customText.trim());
      if (merged.length === 0) return;
      onSubmitAsk(current.id, { [question.id]: merged.join('、') });
    };

    return (
      <div className="dsh-composer-box">
        <div className="dsh-opt-panel">
          <div className="dsh-opt-header">
            <Typography.Text strong className="dsh-opt-question">
              {L(locale, question.question)}
            </Typography.Text>
            {renderPager()}
          </div>

          <div className="dsh-opt-list">
            {question.options.map((opt) => {
              const checked = multiSelected.includes(opt.value);
              return (
                <div
                  key={opt.value}
                  role="checkbox"
                  aria-checked={checked}
                  tabIndex={0}
                  className={`dsh-opt-row dsh-opt-check-row${checked ? ' is-checked' : ''}`}
                  onClick={() => toggleMulti(opt.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      toggleMulti(opt.value);
                    }
                  }}
                >
                  <Checkbox checked={checked} style={{ pointerEvents: 'none' }} />
                  <span className="dsh-opt-label">{L(locale, opt.label)}</span>
                </div>
              );
            })}

            <div
              className={`dsh-opt-row dsh-opt-check-row dsh-opt-custom${customActive ? ' is-editing' : ''}`}
              onClick={() => setCustomActive(true)}
            >
              <Checkbox
                checked={customChecked}
                onClick={(e) => {
                  e.stopPropagation();
                  if (customChecked) {
                    setCustomActive(false);
                    setCustomText('');
                  } else {
                    setCustomActive(true);
                  }
                }}
              />
              {customActive ? (
                <Input
                  autoFocus
                  variant="borderless"
                  value={customText}
                  maxLength={200}
                  style={{ padding: 0, fontSize: 14 }}
                  placeholder={t('workspace.optCustomInput')}
                  onChange={(e) => setCustomText(e.target.value)}
                  onPressEnter={handleSubmitMulti}
                />
              ) : (
                <span className="dsh-opt-label is-muted">{t('workspace.optCustomInput')}</span>
              )}
            </div>
          </div>

          <Flex justify="flex-end" align="center" gap={10} className="dsh-opt-footer">
            <button
              type="button"
              className="dsh-opt-pill-btn"
              onClick={() => onSkipAsk(current.id)}
            >
              {t('workspace.skipAskBtn')}
            </button>
            <button
              type="button"
              className={`dsh-opt-submit-circle${totalPicked > 0 ? ' is-ready' : ''}`}
              disabled={totalPicked === 0}
              aria-label={t('workspace.submitAskBtn')}
              onClick={handleSubmitMulti}
            >
              <ArrowRightOutlined />
            </button>
          </Flex>
        </div>
      </div>
    );
  }

  // 3) Single-select Question Card (exact match to Screenshot 1)
  const canSubmitCustom = customText.trim().length > 0;

  return (
    <div className="dsh-composer-box">
      <div className="dsh-opt-panel">
        <div className="dsh-opt-header">
          <Typography.Text strong className="dsh-opt-question">
            {L(locale, question.question)}
          </Typography.Text>
          {renderPager()}
        </div>

        <div className="dsh-opt-list">
          {question.options.map((opt, idx) => (
            <button
              key={opt.value}
              type="button"
              className={`dsh-opt-row${idx === 0 ? ' is-default' : ''}`}
              onClick={() => onSubmitAsk(current.id, { [question.id]: opt.value })}
            >
              <span className="dsh-opt-num">{idx + 1}</span>
              <span className="dsh-opt-label">{L(locale, opt.label)}</span>
              <ArrowRightOutlined className="dsh-opt-arrow" />
            </button>
          ))}

          <div
            className={`dsh-opt-row dsh-opt-custom${customActive ? ' is-editing' : ''}`}
            onClick={() => setCustomActive(true)}
          >
            <span className="dsh-opt-num">
              <EditOutlined style={{ fontSize: 12 }} />
            </span>
            {customActive ? (
              <Input
                autoFocus
                variant="borderless"
                value={customText}
                maxLength={200}
                style={{ padding: 0, fontSize: 14 }}
                placeholder={t('workspace.optCustomInput')}
                onChange={(e) => setCustomText(e.target.value)}
                onPressEnter={() => {
                  if (canSubmitCustom) {
                    onSubmitAsk(current.id, { [question.id]: customText.trim() });
                  }
                }}
              />
            ) : (
              <span className="dsh-opt-label is-muted">{t('workspace.optCustomInput')}</span>
            )}
          </div>
        </div>

        <Flex justify="flex-end" align="center" gap={10} className="dsh-opt-footer">
          <button
            type="button"
            className="dsh-opt-pill-btn"
            onClick={() => onSkipAsk(current.id)}
          >
            {t('workspace.skipAskBtn')}
          </button>
          {customActive && (
            <button
              type="button"
              className={`dsh-opt-submit-circle${canSubmitCustom ? ' is-ready' : ''}`}
              disabled={!canSubmitCustom}
              aria-label={t('workspace.submitAskBtn')}
              onClick={() => onSubmitAsk(current.id, { [question.id]: customText.trim() })}
            >
              <ArrowRightOutlined />
            </button>
          )}
        </Flex>
      </div>
    </div>
  );
}
