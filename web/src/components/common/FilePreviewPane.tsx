import {
  CheckCircleOutlined,
  CloseOutlined,
  CompressOutlined,
  DownloadOutlined,
  ExpandOutlined,
  ExportOutlined,
  FileExcelOutlined,
  FileImageOutlined,
  FileMarkdownOutlined,
  FilePdfOutlined,
  FilePptOutlined,
  FileTextOutlined,
  FileWordOutlined,
  FolderAddOutlined,
  LinkOutlined,
} from '@ant-design/icons';
import XMarkdown from '@ant-design/x-markdown';
import {
  Alert,
  App as AntdApp,
  Button,
  Descriptions,
  Flex,
  Segmented,
  Space,
  Spin,
  Tabs,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { hubApi, type SpreadsheetPreviewDTO } from '@/api/hubApi';
import { useChatStore } from '@/stores/useChatStore';
import type { FileExtKind, PreviewFileTarget } from '@/types/domain';

function renderBadge(ext: FileExtKind) {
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

function appendQuery(base: string, extra: string): string {
  return `${base}${base.includes('?') ? '&' : '?'}${extra}`;
}

function PreviewContentBody({ doc }: { doc: PreviewFileTarget }) {
  const { t } = useTranslation();
  const upperExt = doc.ext.toUpperCase();
  const signedUrl = doc.signedUrl || (doc.fileId ? `/api/v1/files/${doc.fileId}` : '');

  const isPdf = upperExt === 'PDF';
  const isOfficeDoc = ['DOCX', 'DOC', 'PPTX', 'PPT'].includes(upperExt);
  const isSheet = ['XLSX', 'XLS', 'CSV', 'TSV'].includes(upperExt);
  const isImage = ['PNG', 'JPG', 'JPEG', 'WEBP', 'GIF', 'SVG'].includes(upperExt);
  const isTextOrMd = ['MD', 'MARKDOWN', 'TXT', 'JSON', 'PY', 'SQL', 'YAML', 'YML', 'LOG', 'HTML'].includes(upperExt);

  const [sheetViewMode, setSheetViewMode] = useState<'grid' | 'pdf'>('grid');
  const [activeSheetIdx, setActiveSheetIdx] = useState<string>('0');
  const [sheetData, setSheetData] = useState<SpreadsheetPreviewDTO | null>(null);
  const [sheetErr, setSheetErr] = useState<string | null>(null);

  const [textData, setTextData] = useState<string | null>(null);
  const [textErr, setTextErr] = useState<string | null>(null);

  const [iframeReady, setIframeReady] = useState(false);

  useEffect(() => {
    if (!isSheet || !signedUrl || sheetViewMode !== 'grid') return undefined;
    const ctrl = new AbortController();
    hubApi
      .fetchSpreadsheetPreview(signedUrl, ctrl.signal)
      .then((res) => {
        if (!ctrl.signal.aborted) {
          setSheetData(res);
          setSheetErr(null);
        }
      })
      .catch((err: unknown) => {
        if (!ctrl.signal.aborted) {
          setSheetErr(err instanceof Error && err.message ? err.message : '__SHEET_PREVIEW_ERR__');
        }
      });
    return () => ctrl.abort();
  }, [isSheet, sheetViewMode, signedUrl]);

  useEffect(() => {
    if (!isTextOrMd || !signedUrl) return undefined;
    const ctrl = new AbortController();
    hubApi
      .fetchTextPreview(signedUrl, ctrl.signal)
      .then((res) => {
        if (!ctrl.signal.aborted) {
          let formatted = res.text;
          if (upperExt === 'JSON') {
            try {
              formatted = JSON.stringify(JSON.parse(res.text), null, 2);
            } catch {
              // keep raw text
            }
          }
          setTextData(formatted);
          setTextErr(null);
        }
      })
      .catch((err: unknown) => {
        if (!ctrl.signal.aborted) {
          setTextErr(err instanceof Error && err.message ? err.message : '__TEXT_PREVIEW_ERR__');
        }
      });
    return () => ctrl.abort();
  }, [isTextOrMd, signedUrl, upperExt]);

  const inlineUrl = useMemo(
    () => (signedUrl ? appendQuery(signedUrl, 'disposition=inline') : ''),
    [signedUrl],
  );
  const officePdfUrl = useMemo(
    () => (signedUrl ? appendQuery(signedUrl, 'disposition=inline&format=pdf') : ''),
    [signedUrl],
  );

  if (!signedUrl) {
    return (
      <div className="dsh-preview-body">
        <article className="dsh-preview-paper">
          <Typography.Title level={4} style={{ margin: '0 0 14px', fontSize: 17 }}>
            {doc.fileName}
          </Typography.Title>
          <Descriptions bordered size="small" column={1}>
            <Descriptions.Item label={t('workspace.projectName')}>{doc.projectName || '--'}</Descriptions.Item>
            <Descriptions.Item label={t('common.type')}>{doc.ext}</Descriptions.Item>
            <Descriptions.Item label={t('common.createdAt')}>{doc.createdAt || '--'}</Descriptions.Item>
          </Descriptions>
        </article>
      </div>
    );
  }

  // 1) Native PDF or LibreOffice/Gotenberg Office -> PDF inline viewer
  if (isPdf || isOfficeDoc || (isSheet && sheetViewMode === 'pdf')) {
    const src = isPdf ? inlineUrl : officePdfUrl;
    return (
      <div
        className="dsh-preview-body"
        style={{ padding: isSheet ? '12px 14px' : 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}
      >
        {isSheet && (
          <Flex justify="end" style={{ marginBottom: 8, flexShrink: 0 }}>
            <Segmented
              size="small"
              value={sheetViewMode}
              onChange={(v) => {
                setIframeReady(false);
                setSheetViewMode(v as 'grid' | 'pdf');
              }}
              options={[
                { value: 'grid', label: t('workspace.previewTableGrid') },
                { value: 'pdf', label: t('workspace.previewPdfLayout') },
              ]}
            />
          </Flex>
        )}
        <div style={{ position: 'relative', flex: 1, minHeight: 0 }}>
          {!iframeReady && (
            <Flex
              align="center"
              justify="center"
              style={{ position: 'absolute', inset: 0, background: 'var(--ant-color-bg-layout)', zIndex: 2 }}
            >
              <Spin description={t('workspace.previewLoading')} />
            </Flex>
          )}
          <iframe
            title={doc.fileName}
            src={src}
            onLoad={() => setIframeReady(true)}
            style={{ width: '100%', height: '100%', border: 'none', display: 'block' }}
          />
        </div>
      </div>
    );
  }

  // 2) Interactive Spreadsheet Multi-Sheet Grid (XLSX / CSV / TSV)
  if (isSheet) {
    const sheets = sheetData?.sheets ?? [];
    const currentSheet = sheets[Number(activeSheetIdx)] ?? sheets[0];

    return (
      <div className="dsh-preview-body" style={{ padding: '14px 16px' }}>
        <Flex align="center" justify="space-between" wrap gap={8} style={{ marginBottom: 10 }}>
          {currentSheet ? (
            <Typography.Text type="secondary" style={{ fontSize: 12 }} className="tabular-nums">
              {t('workspace.sheetRowsHint', { total: currentSheet.total_rows })}
            </Typography.Text>
          ) : (
            <span />
          )}
          <Segmented
            size="small"
            value={sheetViewMode}
            onChange={(v) => {
              setIframeReady(false);
              setSheetViewMode(v as 'grid' | 'pdf');
            }}
            options={[
              { value: 'grid', label: t('workspace.previewTableGrid') },
              { value: 'pdf', label: t('workspace.previewPdfLayout') },
            ]}
          />
        </Flex>

        {sheetErr ? (
          <Alert
            type="warning"
            showIcon
            title={sheetErr === '__SHEET_PREVIEW_ERR__' ? t('workspace.sheetPreviewFailed') : sheetErr}
          />
        ) : !sheetData ? (
          <Flex align="center" justify="center" style={{ padding: '64px 0' }}>
            <Spin description={t('workspace.previewLoading')} />
          </Flex>
        ) : (
          <div className="dsh-preview-sheet">
            {sheets.length > 1 && (
              <Tabs
                size="small"
                activeKey={activeSheetIdx}
                onChange={setActiveSheetIdx}
                items={sheets.map((sh, idx) => ({
                  key: String(idx),
                  label: sh.name,
                }))}
              />
            )}
            {currentSheet && (
              <div className="dsh-preview-table-wrap">
                <table className="dsh-preview-table">
                  {currentSheet.headers.length > 0 && (
                    <thead>
                      <tr>
                        {currentSheet.headers.map((h, i) => (
                          <th key={`h_${i}`}>{h || `Col ${i + 1}`}</th>
                        ))}
                      </tr>
                    </thead>
                  )}
                  <tbody>
                    {currentSheet.rows.map((r, rIdx) => (
                      <tr key={`r_${rIdx}`}>
                        {r.map((cell, cIdx) => (
                          <td key={`c_${rIdx}_${cIdx}`} className="tabular-nums">
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  // 3) Image Viewer (PNG / JPG / WEBP / GIF / SVG)
  if (isImage) {
    return (
      <div className="dsh-preview-body" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <img
          src={inlineUrl}
          alt={doc.fileName}
          style={{
            maxWidth: '100%',
            maxHeight: '100%',
            objectFit: 'contain',
            borderRadius: 8,
            border: '1px solid var(--ant-color-border-secondary)',
            background: 'var(--ant-color-bg-container)',
          }}
        />
      </div>
    );
  }

  // 4) Markdown / JSON / Code / Plain Text Viewer
  if (isTextOrMd) {
    return (
      <div className="dsh-preview-body">
        {textErr ? (
          <Alert
            type="warning"
            showIcon
            title={textErr === '__TEXT_PREVIEW_ERR__' ? t('workspace.textPreviewFailed') : textErr}
          />
        ) : textData === null ? (
          <Flex align="center" justify="center" style={{ padding: '64px 0' }}>
            <Spin description={t('workspace.previewLoading')} />
          </Flex>
        ) : (
          <article className="dsh-preview-paper">
            {upperExt === 'MD' || upperExt === 'MARKDOWN' ? (
              <div className="workspace-markdown">
                <XMarkdown content={textData} escapeRawHtml dompurifyConfig={{ FORBID_TAGS: ['img', 'svg', 'video', 'audio', 'iframe', 'style'], FORBID_ATTR: ['style', 'srcset'] }} />
              </div>
            ) : (
              <pre
                style={{
                  margin: 0,
                  fontFamily: 'var(--ant-font-family-code)',
                  fontSize: 12.5,
                  lineHeight: 1.65,
                  whiteSpace: 'pre-wrap',
                  overflowWrap: 'anywhere',
                  color: 'var(--ant-color-text)',
                }}
              >
                {textData}
              </pre>
            )}
          </article>
        )}
      </div>
    );
  }

  // Fallback metadata card for unknown binary formats
  return (
    <div className="dsh-preview-body">
      <article className="dsh-preview-paper">
        <Typography.Title level={5} style={{ margin: '0 0 12px' }}>
          {doc.fileName}
        </Typography.Title>
        <Descriptions bordered size="small" column={1}>
          <Descriptions.Item label={t('common.type')}>{doc.ext}</Descriptions.Item>
          <Descriptions.Item label={t('dossierPage.colSize')}>{doc.sizeLabel}</Descriptions.Item>
        </Descriptions>
      </article>
    </div>
  );
}

export function FilePreviewPane() {
  const { t } = useTranslation();
  const { message } = AntdApp.useApp();

  const activeModule = useChatStore((s) => s.activeModule);
  const previewTarget = useChatStore((s) => s.previewTarget);
  const dossiers = useChatStore((s) => s.dossiers);
  const archiveFileToDossier = useChatStore((s) => s.archiveFileToDossier);
  const closeDossierPreview = useChatStore((s) => s.closeDossierPreview);
  const selectSession = useChatStore((s) => s.selectSession);

  const [wide, setWide] = useState(false);
  const [archiving, setArchiving] = useState(false);

  if (!previewTarget) return null;

  const signedUrl =
    previewTarget.signedUrl || (previewTarget.fileId ? `/api/v1/files/${previewTarget.fileId}` : '');
  const locationLabel =
    previewTarget.storageDriver === 'sandbox'
      ? t('workspace.locSandbox')
      : previewTarget.storageDriver === 'cos'
        ? t('dossierPage.locCos')
        : t('dossierPage.locLocal');

  const isAlreadyArchived = Boolean(
    previewTarget.archivedDossierId ||
      (previewTarget.fileId && dossiers.some((d) => d.fileId === previewTarget.fileId)),
  );

  const handleArchive = async () => {
    if (archiving || isAlreadyArchived) return;
    setArchiving(true);
    try {
      const created = await archiveFileToDossier({
        fileId: previewTarget.fileId,
        sandboxPath: previewTarget.sandboxPath,
        fileName: previewTarget.fileName,
        sessionId: previewTarget.sessionId,
      });
      if (created) {
        void message.success(t('workspace.archiveSuccess'));
      }
    } catch (err) {
      void message.error(err instanceof Error ? err.message : t('workspace.uploadFailed'));
    } finally {
      setArchiving(false);
    }
  };

  const handleDownload = () => {
    if (!signedUrl) return;
    const link = document.createElement('a');
    link.href = appendQuery(signedUrl, 'disposition=attachment');
    link.download = previewTarget.fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    void message.success(t('common.actionSuccess'));
  };

  const handleOpenNewTab = () => {
    if (!signedUrl) return;
    window.open(appendQuery(signedUrl, 'disposition=inline'), '_blank', 'noopener,noreferrer');
  };

  return (
    <aside className={`dsh-preview-pane${wide ? ' is-wide' : ''}`} aria-label={previewTarget.fileName}>
      <div className="dsh-preview-head">
        <div className="dsh-preview-title-wrap">
          {renderBadge(previewTarget.ext)}
          <div style={{ minWidth: 0 }}>
            <Typography.Text
              strong
              ellipsis
              style={{ display: 'block', fontSize: 13.5 }}
              title={previewTarget.fileName}
            >
              {previewTarget.fileName}
            </Typography.Text>
            <Typography.Text type="secondary" style={{ fontSize: 11.5 }} className="tabular-nums">
              {previewTarget.ext.toUpperCase()}
              {previewTarget.sizeLabel ? ` · ${previewTarget.sizeLabel}` : ''}
              {previewTarget.createdAt ? ` · ${previewTarget.createdAt}` : ''}
            </Typography.Text>
          </div>
        </div>

        <Space size={2} style={{ flexShrink: 0 }}>
          {activeModule !== 'dossier' && previewTarget.canArchive && (
            isAlreadyArchived ? (
              <Tag
                color="success"
                icon={<CheckCircleOutlined />}
                style={{ marginInlineEnd: 2, fontSize: 11.5 }}
              >
                {t('workspace.archivedBadge')}
              </Tag>
            ) : (
              <Tooltip title={t('workspace.archiveToDossier')}>
                <Button
                  type="text"
                  size="small"
                  loading={archiving}
                  icon={<FolderAddOutlined />}
                  aria-label={t('workspace.archiveToDossier')}
                  onClick={() => void handleArchive()}
                />
              </Tooltip>
            )
          )}
          {signedUrl && (
            <Tooltip title={t('workspace.openNewTab')}>
              <Button
                type="text"
                size="small"
                icon={<ExportOutlined />}
                aria-label={t('workspace.openNewTab')}
                onClick={handleOpenNewTab}
              />
            </Tooltip>
          )}
          <Tooltip title={t('workspace.downloadFile')}>
            <Button
              type="text"
              size="small"
              icon={<DownloadOutlined />}
              aria-label={t('workspace.downloadFile')}
              disabled={!signedUrl}
              onClick={handleDownload}
            />
          </Tooltip>
          <Tooltip title={wide ? t('workspace.previewRestore') : t('workspace.previewExpand')}>
            <Button
              type="text"
              size="small"
              icon={wide ? <CompressOutlined /> : <ExpandOutlined />}
              aria-label={wide ? t('workspace.previewRestore') : t('workspace.previewExpand')}
              onClick={() => setWide((v) => !v)}
            />
          </Tooltip>
          <Tooltip title={t('workspace.previewClose')}>
            <Button
              type="text"
              size="small"
              icon={<CloseOutlined />}
              aria-label={t('workspace.previewClose')}
              onClick={closeDossierPreview}
            />
          </Tooltip>
        </Space>
      </div>

      <PreviewContentBody
        key={`${previewTarget.id}:${signedUrl}`}
        doc={previewTarget}
      />

      <div className="dsh-preview-foot">
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {locationLabel}
        </Typography.Text>
        {activeModule === 'dossier' && previewTarget.sessionId && (
          <Button
            type="link"
            size="small"
            icon={<LinkOutlined />}
            style={{ padding: 0 }}
            onClick={() => {
              closeDossierPreview();
              selectSession(previewTarget.sessionId!);
            }}
          >
            {t('dossierPage.traceSession')}
          </Button>
        )}
      </div>
    </aside>
  );
}
