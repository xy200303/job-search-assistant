import {
  CheckOutlined,
  DownOutlined,
  FolderAddOutlined,
  FolderOpenOutlined,
  FolderOutlined,
  LaptopOutlined,
  SearchOutlined,
  UpOutlined,
} from '@ant-design/icons';
import { Button, Divider, Flex, Input, Popover, Typography } from 'antd';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { pickBrowserLocalFolder } from '@/components/common/pickLocalFolder';
import { type DemoProject, L } from '@/types/domain';
import { useAuthStore } from '@/stores/useAuthStore';

export interface GroupPickerPopoverProps {
  projects: readonly DemoProject[];
  selectedProjectId: string;
  onSelectProject: (projectId: string) => void;
  onOpenNewGroupModal: () => void;
  onCreateLocalGroup: (folderName: string, displayPath: string) => void;
}

/**
 * WorkBuddy-style group switcher popover:
 * - Search bar ("搜索分组")
 * - Existing groups list
 * - "新建分组" (cloud sandbox auto-workspace)
 * - "选择本地文件夹" (invokes real OS native folder picker)
 */
export function GroupPickerPopover({
  projects,
  selectedProjectId,
  onSelectProject,
  onOpenNewGroupModal,
  onCreateLocalGroup,
}: GroupPickerPopoverProps) {
  const { t } = useTranslation();
  const locale = useAuthStore((s) => s.locale);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const activeGroup =
    projects.find((p) => p.id === selectedProjectId) ??
    projects.find((p) => p.isDefault) ??
    projects[0];

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter((p) => L(locale, p.name).toLowerCase().includes(q));
  }, [locale, projects, query]);

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setQuery('');
      }}
      trigger="click"
      placement="topLeft"
      arrow={false}
      styles={{ content: { padding: 8, borderRadius: 12 } }}
      content={
        <div style={{ width: 228 }} onMouseDown={(e) => e.stopPropagation()}>
          <Input
            size="small"
            variant="filled"
            allowClear
            prefix={<SearchOutlined style={{ color: 'var(--ant-color-text-tertiary)' }} />}
            placeholder={t('workspace.searchWorkspaces')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={{ marginBottom: 6, borderRadius: 8 }}
          />

          <div style={{ maxHeight: 196, overflowY: 'auto' }}>
            <Flex vertical gap={2}>
              {filtered.map((proj) => {
                const selected = proj.id === activeGroup?.id;
                return (
                  <Button
                    key={proj.id}
                    type="text"
                    size="small"
                    style={{
                      height: 32,
                      justifyContent: 'space-between',
                      display: 'flex',
                      alignItems: 'center',
                      paddingInline: 8,
                      borderRadius: 8,
                      background: selected ? 'var(--ant-color-fill-tertiary)' : undefined,
                    }}
                    onClick={() => {
                      onSelectProject(proj.id);
                      setOpen(false);
                    }}
                  >
                    <Flex align="center" gap={8} style={{ minWidth: 0, flex: 1 }}>
                      <FolderOutlined
                        style={{
                          color: selected ? 'var(--ant-color-primary)' : 'var(--ant-color-text-secondary)',
                          flexShrink: 0,
                        }}
                      />
                      <span
                        style={{
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                          fontWeight: selected ? 600 : 400,
                        }}
                      >
                        {L(locale, proj.name)}
                      </span>
                    </Flex>
                    {proj.localMountPath ? (
                      <LaptopOutlined style={{ fontSize: 11, color: 'var(--ant-color-primary)', flexShrink: 0 }} />
                    ) : selected ? (
                      <CheckOutlined style={{ fontSize: 11, color: 'var(--ant-color-primary)', flexShrink: 0 }} />
                    ) : null}
                  </Button>
                );
              })}
            </Flex>
          </div>

          <Divider style={{ margin: '6px 0' }} />

          <Flex vertical gap={2}>
            <Button
              type="text"
              size="small"
              icon={<FolderAddOutlined />}
              style={{ height: 32, justifyContent: 'flex-start', paddingInline: 8, borderRadius: 8 }}
              onClick={() => {
                setOpen(false);
                onOpenNewGroupModal();
              }}
            >
              {t('workspace.newProject')}
            </Button>
            <Button
              type="text"
              size="small"
              icon={<FolderOpenOutlined />}
              style={{ height: 32, justifyContent: 'flex-start', paddingInline: 8, borderRadius: 8 }}
              onClick={async () => {
                setOpen(false);
                const picked = await pickBrowserLocalFolder();
                if (picked) {
                  onCreateLocalGroup(picked.folderName, picked.displayPath);
                }
              }}
            >
              {t('workspace.workspaceModeLocal')}
            </Button>
          </Flex>
        </div>
      }
    >
    <Button
      type="text"
      size="small"
      onMouseDown={(e) => e.stopPropagation()}
      style={{ height: 26, paddingInline: 6, borderRadius: 6, color: 'var(--ant-color-text-secondary)' }}
    >
      <Flex align="center" gap={5}>
        <FolderOutlined style={{ color: 'var(--ant-color-text-secondary)', fontSize: 13 }} />
        <Typography.Text type="secondary" style={{ fontSize: 12.5, maxWidth: 168 }} ellipsis>
          {activeGroup ? L(locale, activeGroup.name) : t('workspace.selectProject')}
        </Typography.Text>
        {open ? (
          <UpOutlined style={{ fontSize: 9.5, color: 'var(--ant-color-text-tertiary)' }} />
        ) : (
          <DownOutlined style={{ fontSize: 9.5, color: 'var(--ant-color-text-tertiary)' }} />
        )}
      </Flex>
    </Button>
    </Popover>
  );
}
