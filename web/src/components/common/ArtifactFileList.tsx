import {
  CheckCircleOutlined,
  DeleteOutlined,
  DownloadOutlined,
  EyeOutlined,
  FileExcelOutlined,
  FileImageOutlined,
  FileMarkdownOutlined,
  FilePdfOutlined,
  FilePptOutlined,
  FileTextOutlined,
  FileWordOutlined,
  FolderAddOutlined,
} from '@ant-design/icons';
import { Tag, Tooltip } from 'antd';
import { useTranslation } from 'react-i18next';
import type { DeliverableRef } from '@/types/domain';

export interface ArtifactListItem {
  id: string;
  fileName: string;
  ext: DeliverableRef['ext'];
  sizeLabel: string;
  locationLabel: string;
  createdAt: string;
  canArchive?: boolean;
  archived?: boolean;
}

export interface ArtifactFileListProps {
  items: ArtifactListItem[];
  onPreview: (item: ArtifactListItem) => void;
  onDownload: (item: ArtifactListItem) => void;
  onArchive?: (item: ArtifactListItem) => void;
  onDelete?: (item: ArtifactListItem) => void;
}

function renderFileBadge(ext: DeliverableRef['ext']) {
  const upper = ext.toUpperCase();
  if (upper === 'PDF') {
    return (
      <span className="dsh-file-badge is-pdf">
        <FilePdfOutlined />
      </span>
    );
  }
  if (upper === 'XLSX' || upper === 'XLS' || upper === 'CSV' || upper === 'TSV') {
    return (
      <span className="dsh-file-badge is-xlsx">
        <FileExcelOutlined />
      </span>
    );
  }
  if (upper === 'PPTX' || upper === 'PPT') {
    return (
      <span className="dsh-file-badge is-pptx">
        <FilePptOutlined />
      </span>
    );
  }
  if (upper === 'DOCX' || upper === 'DOC') {
    return (
      <span className="dsh-file-badge is-docx">
        <FileWordOutlined />
      </span>
    );
  }
  if (['PNG', 'JPG', 'JPEG', 'WEBP', 'GIF', 'SVG'].includes(upper)) {
    return (
      <span className="dsh-file-badge is-docx">
        <FileImageOutlined />
      </span>
    );
  }
  if (upper === 'MD' || upper === 'MARKDOWN') {
    return (
      <span className="dsh-file-badge is-docx">
        <FileMarkdownOutlined />
      </span>
    );
  }
  return (
    <span className="dsh-file-badge is-docx">
      <FileTextOutlined />
    </span>
  );
}

/**
 * Clean full-width file list view modeled after modern cloud drive / doc workspace lists:
 * Borderless header, crisp format badges, full untruncated filenames, muted metadata columns,
 * and hover-reveal preview/download/archive actions.
 */
export function ArtifactFileList({
  items,
  onPreview,
  onDownload,
  onArchive,
  onDelete,
}: ArtifactFileListProps) {
  const { t } = useTranslation();

  return (
    <div className="dsh-file-list">
      <div className="dsh-file-list-head">
        <span>{t('dossierPage.colName')}</span>
        <span>{t('dossierPage.colSize')}</span>
        <span className="dsh-file-col-opt">{t('dossierPage.colLocation')}</span>
        <span className="dsh-file-col-opt">{t('dossierPage.colTime')}</span>
        <span />
      </div>

      <div className="dsh-file-list-body">
        {items.map((item) => (
          <div
            key={item.id}
            role="button"
            tabIndex={0}
            className="dsh-file-row"
            onClick={() => onPreview(item)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onPreview(item);
              }
            }}
          >
            <div className="dsh-file-name-cell">
              {renderFileBadge(item.ext)}
              <span className="dsh-file-name" title={item.fileName}>
                {item.fileName}
              </span>
              {item.archived && (
                <Tag
                  color="success"
                  icon={<CheckCircleOutlined />}
                  style={{ marginInlineEnd: 0, fontSize: 11, lineHeight: '18px' }}
                >
                  {t('workspace.archivedBadge')}
                </Tag>
              )}
            </div>

            <span className="dsh-file-meta tabular-nums">{item.sizeLabel}</span>
            <span className="dsh-file-meta dsh-file-col-opt">{item.locationLabel}</span>
            <span className="dsh-file-meta tabular-nums dsh-file-col-opt">{item.createdAt}</span>

            <div className="dsh-file-actions">
              {item.canArchive && !item.archived && onArchive && (
                <Tooltip title={t('workspace.archiveToDossier')}>
                  <button
                    type="button"
                    className="dsh-file-action-btn"
                    aria-label={t('workspace.archiveToDossier')}
                    onClick={(e) => {
                      e.stopPropagation();
                      onArchive(item);
                    }}
                  >
                    <FolderAddOutlined />
                  </button>
                </Tooltip>
              )}
              <Tooltip title={t('common.detail')}>
                <button
                  type="button"
                  className="dsh-file-action-btn"
                  aria-label={t('common.detail')}
                  onClick={(e) => {
                    e.stopPropagation();
                    onPreview(item);
                  }}
                >
                  <EyeOutlined />
                </button>
              </Tooltip>
              <Tooltip title={t('workspace.downloadFile')}>
                <button
                  type="button"
                  className="dsh-file-action-btn"
                  aria-label={t('workspace.downloadFile')}
                  onClick={(e) => {
                    e.stopPropagation();
                    onDownload(item);
                  }}
                >
                  <DownloadOutlined />
                </button>
              </Tooltip>
              {onDelete && (
                <Tooltip title={t('dossierPage.deleteDossierBtn')}>
                  <button
                    type="button"
                    className="dsh-file-action-btn"
                    aria-label={t('dossierPage.deleteDossierBtn')}
                    style={{ color: 'var(--ant-color-error)' }}
                    onClick={(e) => {
                      e.stopPropagation();
                      onDelete(item);
                    }}
                  >
                    <DeleteOutlined />
                  </button>
                </Tooltip>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
