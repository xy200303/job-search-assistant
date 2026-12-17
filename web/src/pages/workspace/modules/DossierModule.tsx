import { UploadOutlined } from '@ant-design/icons';
import {
  App as AntdApp,
  Button,
  Empty,
  Flex,
  Input,
  Segmented,
  Space,
  Tag,
  Typography,
} from 'antd';
import { type ChangeEvent, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { hubApi } from '@/api/hubApi';
import { ArtifactFileList } from '@/components/common/ArtifactFileList';
import { ConfirmModal } from '@/components/common/ConfirmModal';
import { useAuthStore } from '@/stores/useAuthStore';
import { useChatStore } from '@/stores/useChatStore';
import { L } from '@/types/domain';

export function DossierModule() {
  const { t } = useTranslation();
  const { message } = AntdApp.useApp();
  const locale = useAuthStore((s) => s.locale);
  const accessToken = useAuthStore((s) => s.accessToken);
  const tenantId = useAuthStore((s) => s.tenantId);

  const dossiers = useChatStore((s) => s.dossiers);
  const selectedProjectId = useChatStore((s) => s.selectedProjectId);
  const projects = useChatStore((s) => s.projects);
  const prependDossier = useChatStore((s) => s.prependDossier);
  const deleteDossierById = useChatStore((s) => s.deleteDossierById);
  const openDossierPreview = useChatStore((s) => s.openDossierPreview);

  const [extFilter, setExtFilter] = useState<string>('ALL');
  const [keyword, setKeyword] = useState('');
  const [uploading, setUploading] = useState(false);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);

  const filtered = useMemo(() => {
    return dossiers.filter((d) => {
      if (extFilter !== 'ALL' && d.ext.toUpperCase() !== extFilter) return false;
      if (keyword.trim()) {
        const q = keyword.trim().toLowerCase();
        return L(locale, d.fileName).toLowerCase().includes(q) || L(locale, d.projectName).toLowerCase().includes(q);
      }
      return true;
    });
  }, [dossiers, extFilter, keyword, locale]);

  const listItems = useMemo(
    () =>
      filtered.map((row) => ({
        id: row.id,
        fileName: L(locale, row.fileName),
        ext: row.ext,
        sizeLabel: row.sizeBytes,
        locationLabel:
          row.storageDriver === 'cos' ? t('dossierPage.locCos') : t('dossierPage.locLocal'),
        createdAt: row.createdAt,
      })),
    [filtered, locale, t],
  );

  const handleUploadDossier = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0 || !accessToken) return;
    setUploading(true);
    try {
      const projName =
        projects.find((p) => p.id === selectedProjectId)?.name.zh ?? '默认分组';
      const nowStr = new Date().toISOString().slice(0, 16).replace('T', ' ');
      let firstId = '';
      for (const f of Array.from(files)) {
        const uploaded = await hubApi.uploadWorkspaceFile(
          accessToken,
          f,
          { scene: 'dossier', projectId: selectedProjectId, promoteDossier: true },
          tenantId,
        );
        const did = uploaded.dossier_id || uploaded.file_id;
        if (!firstId) firstId = did;
        prependDossier({
          id: did,
          fileId: uploaded.file_id,
          storageDriver: uploaded.storage_driver === 'cos' ? 'cos' : 'local',
          fileName: { zh: uploaded.name, en: uploaded.name },
          ext: uploaded.ext,
          sizeBytes: uploaded.size_label,
          projectName: { zh: projName, en: projName },
          sourceKind: 'chat',
          sessionId: '',
          createdAt: nowStr,
          signedUrl: uploaded.signed_url,
          summary: { zh: uploaded.name, en: uploaded.name },
        });
      }
      void message.success(t('common.savedSuccess'));
      if (firstId) {
        openDossierPreview(firstId);
      }
    } catch (err: unknown) {
      void message.error(err instanceof Error ? err.message : t('workspace.uploadFailed'));
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const hasActiveFilter = extFilter !== 'ALL' || Boolean(keyword.trim());

  return (
    <div className="dsh-module-wrap">
      <input
        ref={uploadInputRef}
        type="file"
        multiple
        accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.ppt,.pptx,.md,.txt,.json,.png,.jpg,.jpeg,.webp"
        style={{ display: 'none' }}
        onChange={(e) => void handleUploadDossier(e)}
      />

      <Flex align="flex-start" justify="space-between" wrap gap={12} style={{ marginBottom: 16 }}>
        <div style={{ minWidth: 0 }}>
          <Flex align="center" gap={8}>
            <Typography.Title level={4} style={{ margin: 0 }}>
              {t('dossierPage.title')}
            </Typography.Title>
            <Tag className="tabular-nums" style={{ marginInlineEnd: 0 }}>
              {dossiers.length}
            </Tag>
          </Flex>
          <Typography.Text type="secondary" style={{ fontSize: 13, display: 'block', marginTop: 4 }}>
            {t('dossierPage.subtitle')}
          </Typography.Text>
        </div>

        <Button
          type="primary"
          icon={<UploadOutlined />}
          loading={uploading}
          onClick={() => uploadInputRef.current?.click()}
        >
          {t('workspace.uploadDossierBtn')}
        </Button>
      </Flex>

      <Flex align="center" justify="space-between" wrap gap={10} style={{ marginBottom: 16 }}>
        <Segmented
          value={extFilter}
          onChange={(v) => setExtFilter(String(v))}
          options={[
            { value: 'ALL', label: t('dossierPage.allTypes') },
            { value: 'PDF', label: 'PDF' },
            { value: 'DOCX', label: 'Word' },
            { value: 'XLSX', label: 'Excel' },
            { value: 'PPTX', label: 'PPT' },
            { value: 'MD', label: 'MD' },
          ]}
        />
        <Space size={8} wrap>
          <Input.Search
            allowClear
            placeholder={t('common.search')}
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            style={{ width: 240 }}
          />
          {hasActiveFilter && (
            <Button
              onClick={() => {
                setExtFilter('ALL');
                setKeyword('');
              }}
            >
              {t('common.reset')}
            </Button>
          )}
        </Space>
      </Flex>

      {listItems.length === 0 ? (
        hasActiveFilter ? (
          <Empty description={t('common.emptySearch')} style={{ marginTop: 64 }}>
            <Button
              onClick={() => {
                setExtFilter('ALL');
                setKeyword('');
              }}
            >
              {t('common.reset')}
            </Button>
          </Empty>
        ) : (
          <Empty
            style={{ marginTop: 64 }}
            description={
              <Flex vertical gap={4} align="center">
                <span>{t('common.emptyData')}</span>
                <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
                  {t('dossierPage.emptyVaultDesc')}
                </Typography.Text>
              </Flex>
            }
          >
            <Button
              type="primary"
              icon={<UploadOutlined />}
              loading={uploading}
              onClick={() => uploadInputRef.current?.click()}
            >
              {t('workspace.uploadDossierBtn')}
            </Button>
          </Empty>
        )
      ) : (
        <ArtifactFileList
          items={listItems}
          onPreview={(item) => openDossierPreview(item.id)}
          onDownload={(item) => {
            const matched = dossiers.find((d) => d.id === item.id);
            if (!matched?.signedUrl) {
              void message.warning(t('dossierPage.noPreviewHint'));
              return;
            }
            const link = document.createElement('a');
            const sep = matched.signedUrl.includes('?') ? '&' : '?';
            link.href = `${matched.signedUrl}${sep}disposition=attachment`;
            link.download = L(locale, matched.fileName);
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            void message.success(t('common.actionSuccess'));
          }}
          onDelete={(item) => setDeleteTargetId(item.id)}
        />
      )}

      <ConfirmModal
        open={Boolean(deleteTargetId)}
        title={t('dossierPage.deleteDossierBtn')}
        description={t('dossierPage.deleteDossierConfirm')}
        confirmText={t('common.delete')}
        onCancel={() => setDeleteTargetId(null)}
        onConfirm={() => {
          if (!deleteTargetId) return;
          const target = deleteTargetId;
          setDeleteTargetId(null);
          void deleteDossierById(target)
            .then(() => message.success(t('common.actionSuccess')))
            .catch((err: unknown) => message.error(err instanceof Error ? err.message : t('common.actionFailed')));
        }}
      />
    </div>
  );
}
