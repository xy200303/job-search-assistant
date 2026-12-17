import {
  CheckOutlined,
  DownOutlined,
  FileTextOutlined,
  FolderAddOutlined,
  FolderOpenOutlined,
  FolderOutlined,
  LaptopOutlined,
  PictureOutlined,
  PlusOutlined,
  SafetyOutlined,
  SearchOutlined,
  UpOutlined,
} from '@ant-design/icons';
import { Bubble, FileCard, Prompts, Sender } from '@ant-design/x';
import XMarkdown from '@ant-design/x-markdown';
import {
  Avatar,
  Breadcrumb,
  Button,
  Divider,
  Dropdown,
  Flex,
  Input,
  Popover,
  Select,
  Space,
  Typography,
} from 'antd';
import { type ChangeEvent, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AetherLogo } from '@/components/AetherLogo';
import { useAppStore } from '@/stores/useAppStore';

interface AttachedFile {
  key: string;
  name: string;
  byte: number;
}

export function ChatView() {
  const { t } = useTranslation();

  const loggedIn = useAppStore((s) => s.loggedIn);
  const openLoginModal = useAppStore((s) => s.openLoginModal);
  const locale = useAppStore((s) => s.locale);
  const projects = useAppStore((s) => s.projects);
  const selectedProjectId = useAppStore((s) => s.selectedProjectId);
  const setSelectedProjectId = useAppStore((s) => s.setSelectedProjectId);
  const openNewGroupModal = useAppStore((s) => s.openNewGroupModal);
  const createProject = useAppStore((s) => s.createProject);
  const addAllowedDir = useAppStore((s) => s.addAllowedDir);
  const sessions = useAppStore((s) => s.sessions);
  const activeSessionId = useAppStore((s) => s.activeSessionId);
  const availableModels = useAppStore((s) => s.availableModels);
  const selectedModel = useAppStore((s) => s.selectedModel);
  const setSelectedModel = useAppStore((s) => s.setSelectedModel);
  const isStreaming = useAppStore((s) => s.isStreaming);
  const streamingText = useAppStore((s) => s.streamingText);
  const permMode = useAppStore((s) => s.permMode);
  const setPermMode = useAppStore((s) => s.setPermMode);
  const sendMessage = useAppStore((s) => s.sendMessage);

  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<AttachedFile[]>([]);
  const [groupOpen, setGroupOpen] = useState(false);
  const [groupQuery, setGroupQuery] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeSession = loggedIn ? sessions.find((s) => s.id === activeSessionId) ?? null : null;
  const activeProject = projects.find((p) => p.id === (activeSession?.projectId ?? selectedProjectId)) ?? projects[0];

  const handleFileSelect = (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const next = Array.from(files).map((f) => ({
      key: `df_${Date.now()}_${f.name}`,
      name: f.name,
      byte: f.size,
    }));
    setAttachments((prev) => [...prev, ...next]);
    e.target.value = '';
  };

  const submitPrompt = (val?: string) => {
    const trimmed = (val ?? input).trim();
    if ((!trimmed && attachments.length === 0) || isStreaming) return;
    if (!loggedIn) {
      openLoginModal();
      return;
    }
    const prefix =
      val === undefined && attachments.length > 0
        ? `[📎 ${attachments.map((a) => a.name).join(', ')}] `
        : '';
    sendMessage(`${prefix}${trimmed || 'Analyze attached files'}`);
    setInput('');
    if (val === undefined) setAttachments([]);
  };

  const renderSender = () => (
    <div className="dsh-composer-tray">
      <input ref={fileInputRef} type="file" multiple style={{ display: 'none' }} onChange={handleFileSelect} />

      <Sender
        className="dsh-sender"
        value={input}
        loading={isStreaming}
        autoSize={{ minRows: 2, maxRows: 6 }}
        placeholder={t('workspace.composerPlaceholder')}
        onChange={(v) => setInput(v)}
        onSubmit={() => submitPrompt()}
        suffix={false}
        header={
          <Sender.Header open={attachments.length > 0} closable={false}>
            <FileCard.List
              size="small"
              removable
              items={attachments.map((att) => ({ key: att.key, name: att.name, byte: att.byte }))}
              onRemove={(item) =>
                setAttachments((prev) => prev.filter((x) => x.key !== String(item.key)))
              }
            />
          </Sender.Header>
        }
        footer={(_, { components: { SendButton, LoadingButton } }) => (
          <Flex align="center" justify="space-between" gap={8}>
            <Dropdown
              trigger={['click']}
              placement="topLeft"
              menu={{
                items: [
                  {
                    key: 'doc',
                    icon: <FileTextOutlined />,
                    label: t('workspace.uploadDoc'),
                    onClick: () => fileInputRef.current?.click(),
                  },
                  {
                    key: 'img',
                    icon: <PictureOutlined />,
                    label: t('workspace.uploadImage'),
                    onClick: () => fileInputRef.current?.click(),
                  },
                  {
                    key: 'pc',
                    icon: <FolderOpenOutlined />,
                    label: t('workspace.attachPcArchive'),
                    onClick: async () => {
                      const dir = await window.api?.selectDirectory();
                      if (dir) {
                        addAllowedDir(dir);
                        setAttachments((prev) => [
                          ...prev,
                          { key: `dpc_${Date.now()}`, name: dir, byte: 0 },
                        ]);
                      }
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

            {isStreaming ? (
              <LoadingButton />
            ) : (
              <SendButton
                type="primary"
                shape="circle"
                disabled={!input.trim() && attachments.length === 0}
              />
            )}
          </Flex>
        )}
      />

      <div className="dsh-composer-subbar">
        <Flex align="center" gap={8} wrap>
          <Popover
            open={groupOpen}
            onOpenChange={(next) => {
              setGroupOpen(next);
              if (!next) setGroupQuery('');
            }}
            trigger="click"
            placement="topLeft"
            arrow={false}
            styles={{ content: { padding: 8, borderRadius: 12 } }}
            content={
              <div style={{ width: 224 }} onMouseDown={(e) => e.stopPropagation()}>
                <Input
                  size="small"
                  variant="filled"
                  allowClear
                  prefix={<SearchOutlined />}
                  placeholder={t('workspace.searchGroups')}
                  value={groupQuery}
                  onChange={(e) => setGroupQuery(e.target.value)}
                  style={{ marginBottom: 6, borderRadius: 8 }}
                />
                <Flex vertical gap={2}>
                  {projects
                    .filter((p) => {
                      const q = groupQuery.trim().toLowerCase();
                      if (!q) return true;
                      return (locale === 'en-US' ? p.nameEn : p.nameZh).toLowerCase().includes(q);
                    })
                    .map((p) => {
                      const selected = p.id === activeProject?.id;
                      return (
                        <Button
                          key={p.id}
                          type="text"
                          size="small"
                          style={{ justifyContent: 'space-between', display: 'flex', alignItems: 'center' }}
                          onClick={() => {
                            setSelectedProjectId(p.id);
                            setGroupOpen(false);
                          }}
                        >
                          <Space size={6}>
                            <FolderOutlined />
                            <span>{locale === 'en-US' ? p.nameEn : p.nameZh}</span>
                          </Space>
                          {selected && <CheckOutlined style={{ fontSize: 11, color: 'var(--ant-color-primary)' }} />}
                        </Button>
                      );
                    })}
                </Flex>
                <Divider style={{ margin: '6px 0' }} />
                <Flex vertical gap={2}>
                  <Button
                    type="text"
                    size="small"
                    icon={<FolderAddOutlined />}
                    style={{ justifyContent: 'flex-start' }}
                    onClick={() => {
                      setGroupOpen(false);
                      openNewGroupModal();
                    }}
                  >
                    {t('workspace.newProject')}
                  </Button>
                  <Button
                    type="text"
                    size="small"
                    icon={<FolderOpenOutlined />}
                    style={{ justifyContent: 'flex-start' }}
                    onClick={async () => {
                      setGroupOpen(false);
                      const dir = await window.api?.selectDirectory();
                      if (dir) {
                        const segs = dir.split(/[\\/]/).filter(Boolean);
                        const name = segs[segs.length - 1] ?? dir;
                        await createProject(name, dir);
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
              style={{ height: 26, paddingInline: 6, color: 'var(--ant-color-text-secondary)' }}
            >
              <Space size={5}>
                <FolderOutlined style={{ fontSize: 13 }} />
                <span style={{ fontSize: 12.5 }}>
                  {activeProject
                    ? locale === 'en-US'
                      ? activeProject.nameEn
                      : activeProject.nameZh
                    : t('workspace.selectGroup')}
                </span>
                {groupOpen ? <UpOutlined style={{ fontSize: 9.5 }} /> : <DownOutlined style={{ fontSize: 9.5 }} />}
              </Space>
            </Button>
          </Popover>

          <Select
            size="small"
            variant="borderless"
            value={selectedModel || undefined}
            placeholder={t('workspace.selectModelPlaceholder')}
            popupMatchSelectWidth={false}
            style={{ fontSize: 12.5, minWidth: 150 }}
            onChange={setSelectedModel}
            options={availableModels.map((m) => ({
              value: m.model_code,
              label: m.display_name || m.model_code,
            }))}
          />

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
              { value: 'confirm', label: t('workspace.permConfirm') },
              { value: 'readonly', label: t('workspace.permReadOnly') },
            ]}
          />
        </Flex>

        {activeProject?.localMountPath && (
          <Typography.Text type="secondary" ellipsis style={{ fontSize: 11.5, maxWidth: 240 }}>
            <LaptopOutlined style={{ marginInlineEnd: 4, color: 'var(--ant-color-primary)' }} />
            {activeProject.localMountPath}
          </Typography.Text>
        )}
      </div>
    </div>
  );

  return (
    <Flex vertical style={{ height: '100%' }}>
      {activeSession && (
        <header
          style={{
            padding: '10px 22px',
            borderBottom: '0.5px solid var(--ant-color-border)',
            background: 'var(--ant-color-bg-container)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <Breadcrumb
            items={[
              { title: activeProject ? (locale === 'en-US' ? activeProject.nameEn : activeProject.nameZh) : t('app.name') },
              { title: locale === 'en-US' ? activeSession.titleEn : activeSession.titleZh },
            ]}
          />
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            <FolderOpenOutlined style={{ marginInlineEnd: 6 }} />
            {t('workspace.dropZoneHint')}
          </Typography.Text>
        </header>
      )}

      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column' }}>
        {!activeSession ? (
          <div
            style={{
              flex: 1,
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'center',
              alignItems: 'center',
              padding: '24px 24px 60px',
            }}
          >
            <div style={{ width: '100%', maxWidth: 800 }}>
              <Flex align="center" justify="center" gap={12} style={{ marginBottom: 22 }}>
                <AetherLogo size={28} />
                <Typography.Title level={3} style={{ margin: 0, fontSize: 24, fontWeight: 600 }}>
                  {t('workspace.welcomeTitle')}
                </Typography.Title>
              </Flex>

              <div style={{ marginBottom: 14 }}>
                <Prompts
                  wrap
                  styles={{ item: { borderRadius: 999, padding: '5px 14px' } }}
                  items={[t('workspace.prompt1'), t('workspace.prompt2'), t('workspace.prompt3'), t('workspace.prompt4')].map(
                    (label, idx) => ({ key: String(idx), label }),
                  )}
                  onItemClick={({ data }) => submitPrompt(String(data.label))}
                />
              </div>

              {renderSender()}
            </div>
          </div>
        ) : (
          <>
            <div style={{ width: '100%', maxWidth: 780, margin: '0 auto', padding: '20px 24px 16px', flex: 1 }}>
              <Flex vertical gap={22}>
                {activeSession.turns.map((turn) => {
                  const md = locale === 'en-US' ? turn.markdownEn : turn.markdownZh;
                  if (turn.role === 'user') {
                    return (
                      <Bubble
                        key={turn.id}
                        placement="end"
                        variant="filled"
                        shape="corner"
                        avatar={
                          <Avatar size={26} style={{ backgroundColor: 'var(--ant-color-primary)', fontSize: 11 }}>
                            U
                          </Avatar>
                        }
                        content={md}
                      />
                    );
                  }
                  return (
                    <Bubble
                      key={turn.id}
                      placement="start"
                      variant="borderless"
                      avatar={<AetherLogo size={26} />}
                      content={
                        <div className="workspace-markdown">
                          <XMarkdown content={md} />
                        </div>
                      }
                    />
                  );
                })}
                {isStreaming && streamingText && (
                  <Bubble
                    key="streaming_live"
                    placement="start"
                    variant="borderless"
                    avatar={<AetherLogo size={26} />}
                    content={
                      <div className="workspace-markdown">
                        <XMarkdown content={streamingText} />
                      </div>
                    }
                  />
                )}
              </Flex>
            </div>

            <div className="dsh-composer-seat">
              {renderSender()}
              <div style={{ textAlign: 'center', marginTop: 6 }}>
                <Typography.Text type="secondary" style={{ fontSize: 11.5 }}>
                  {t('app.aiDisclaimer')}
                </Typography.Text>
              </div>
            </div>
          </>
        )}
      </div>
    </Flex>
  );
}
