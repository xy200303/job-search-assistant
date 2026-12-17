import {
  DesktopOutlined,
  FolderOpenOutlined,
  FolderOutlined,
  ReloadOutlined,
  SearchOutlined,
} from '@ant-design/icons';
import { Button, Empty, Flex, Input, Modal, Select, Space, Tag, Tree, Typography } from 'antd';
import type { DataNode } from 'antd/es/tree';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { hubApi } from '@/api/hubApi';
import { useAuthStore } from '@/stores/useAuthStore';
import { type BoundLocalDir, type DesktopDeviceRow, L } from '@/types/domain';

export interface RemoteDirPickerModalProps {
  open: boolean;
  initialPath?: string;
  onCancel: () => void;
  onSelect: (dir: BoundLocalDir) => void;
}

export function RemoteDirPickerModal({
  open,
  initialPath,
  onCancel,
  onSelect,
}: RemoteDirPickerModalProps) {
  const { t } = useTranslation();
  const locale = useAuthStore((s) => s.locale);
  const accessToken = useAuthStore((s) => s.accessToken);
  const tenantId = useAuthStore((s) => s.tenantId);

  const [onlineDevices, setOnlineDevices] = useState<DesktopDeviceRow[]>([]);
  const [deviceId, setDeviceId] = useState<string>('');
  const [keyword, setKeyword] = useState('');
  const [selectedPath, setSelectedPath] = useState<string>(initialPath ?? '');
  const [refreshing, setRefreshing] = useState(false);

  const fetchDevices = useCallback(async () => {
    if (!accessToken) return;
    setRefreshing(true);
    try {
      const rows = await hubApi.listWorkspaceDevices(accessToken, tenantId);
      const online = rows
        .filter((d) => d.status === 'online')
        .map((d) => ({
          id: d.id,
          name: { zh: d.name, en: d.name },
          owner: { zh: d.owner, en: d.owner },
          fingerprint: d.fingerprint,
          status: d.status,
          authorizedDirs: d.authorized_dirs,
          lastHeartbeat: d.last_heartbeat,
        }));
      setOnlineDevices(online);
      if (online.length > 0) {
        const firstDev = online[0];
        setDeviceId((prev) => (online.some((it) => it.id === prev) ? prev : firstDev.id));
        setSelectedPath((prev) => prev || initialPath || firstDev.authorizedDirs[0] || '');
      }
    } catch {
      // ignore
    } finally {
      setRefreshing(false);
    }
  }, [accessToken, initialPath, tenantId]);

  useEffect(() => {
    if (open) {
      setKeyword('');
      void fetchDevices();
    }
  }, [fetchDevices, open]);

  const activeDevice = onlineDevices.find((d) => d.id === deviceId) ?? onlineDevices[0] ?? null;

  const treeData: DataNode[] = useMemo(() => {
    if (!activeDevice) return [];
    const kw = keyword.trim().toLowerCase();
    return activeDevice.authorizedDirs
      .filter((dir) => !kw || dir.toLowerCase().includes(kw))
      .map((dir) => ({
        key: dir,
        title: dir,
        icon: ({ selected }) =>
          selected ? (
            <FolderOpenOutlined style={{ color: 'var(--ant-color-primary)' }} />
          ) : (
            <FolderOutlined style={{ color: 'var(--ant-color-text-secondary)' }} />
          ),
      }));
  }, [activeDevice, keyword]);

  const handleConfirm = () => {
    if (!selectedPath || !activeDevice) return;
    onSelect({
      deviceId: activeDevice.id,
      deviceName: activeDevice.name,
      path: selectedPath,
    });
  };

  return (
    <Modal
      open={open}
      centered
      width={540}
      mask={{ closable: false }}
      title={t('workspace.dirPickerTitle')}
      onCancel={onCancel}
      footer={
        <Flex justify="flex-end" gap={24}>
          <Button style={{ width: 108 }} onClick={onCancel}>
            {t('common.cancel')}
          </Button>
          <Button
            type="primary"
            style={{ minWidth: 108 }}
            disabled={!selectedPath || !activeDevice}
            onClick={handleConfirm}
          >
            {t('workspace.dirPickerConfirm')}
          </Button>
        </Flex>
      }
    >
      <Flex vertical gap={12} style={{ marginTop: 8 }}>
        <Flex align="center" gap={8}>
          <Select
            style={{ flex: 1 }}
            value={deviceId || undefined}
            placeholder={t('common.emptyData')}
            onChange={(nextId) => {
              setDeviceId(nextId);
              const nextDev = onlineDevices.find((d) => d.id === nextId);
              setSelectedPath(nextDev?.authorizedDirs[0] ?? '');
            }}
            options={onlineDevices.map((d) => ({
              value: d.id,
              label: (
                <Space size={6}>
                  <DesktopOutlined style={{ color: 'var(--ant-color-success)' }} />
                  <span>{L(locale, d.name)}</span>
                  <Tag color="success" style={{ marginInlineEnd: 0, fontSize: 11 }}>
                    {t('common.online')}
                  </Tag>
                </Space>
              ),
            }))}
          />
          <Button
            icon={<ReloadOutlined spin={refreshing} />}
            onClick={() => void fetchDevices()}
            aria-label={t('common.refresh')}
          />
        </Flex>

        <Input
          allowClear
          prefix={<SearchOutlined style={{ color: 'var(--ant-color-text-tertiary)' }} />}
          placeholder={t('workspace.dirPickerSearch')}
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
        />

        <div
          style={{
            height: 240,
            overflowY: 'auto',
            padding: '8px 10px',
            borderRadius: 8,
            border: '1px solid var(--ant-color-border)',
            background: 'var(--ant-color-fill-quaternary)',
          }}
        >
          {treeData.length === 0 ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('common.emptyData')} />
          ) : (
            <Tree
              blockNode
              showIcon
              className="pm-org-tree"
              selectedKeys={selectedPath ? [selectedPath] : []}
              onSelect={(keys) => {
                if (keys[0]) setSelectedPath(String(keys[0]));
              }}
              treeData={treeData}
            />
          )}
        </div>

        <Flex
          align="center"
          justify="space-between"
          gap={8}
          style={{
            padding: '8px 12px',
            borderRadius: 8,
            background: 'var(--ant-color-fill-tertiary)',
          }}
        >
          <Typography.Text type="secondary" style={{ fontSize: 12, flexShrink: 0 }}>
            {t('workspace.dirPickerSelected')}
          </Typography.Text>
          <Typography.Text code ellipsis style={{ fontSize: 12 }}>
            {selectedPath || '--'}
          </Typography.Text>
        </Flex>

        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          {t('workspace.dirPickerHint')}
        </Typography.Text>
      </Flex>
    </Modal>
  );
}
