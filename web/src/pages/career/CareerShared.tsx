import { Button, Skeleton } from 'antd';
import { useTranslation } from 'react-i18next';
import { clampScore } from './careerUtils';

export function CareerLoading({ rows = 6 }: { rows?: number }) {
  const { t } = useTranslation();
  return (
    <div className="career-loading" role="status" aria-live="polite" aria-busy="true" aria-label={t('career.common.loading')}>
      <Skeleton active paragraph={{ rows }} />
    </div>
  );
}

export function CareerError({
  title,
  message,
  onRetry,
}: {
  title?: string;
  message?: string;
  onRetry: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="career-error-box" role="alert">
      <h3>{title ?? t('career.common.errorTitle')}</h3>
      {message ? <p>{message}</p> : null}
      <Button type="primary" onClick={onRetry}>
        {t('career.common.retry')}
      </Button>
    </div>
  );
}

export function ScoreMeter({ label, value }: { label: string; value: number }) {
  const percent = clampScore(value);
  const rounded = Math.round(percent);
  return (
    <div className="career-meter">
      <span className="career-meter-label">{label}</span>
      <div
        className="career-meter-track"
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={rounded}
      >
        <span className="career-meter-fill" style={{ width: `${percent}%` }} />
      </div>
      <span className="career-meter-value">{rounded}</span>
    </div>
  );
}
