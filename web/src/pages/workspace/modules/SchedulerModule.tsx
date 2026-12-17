import {
  ClockCircleOutlined,
  DeleteOutlined,
  FolderOpenOutlined,
  HistoryOutlined,
  MessageOutlined,
  PlayCircleOutlined,
  PlusOutlined,
  ReloadOutlined,
  WechatOutlined,
} from '@ant-design/icons';
import { ModalForm, ProFormSwitch, ProFormText, ProFormTextArea } from '@ant-design/pro-components';
import {
  Alert,
  App as AntdApp,
  Badge,
  Button,
  Col,
  Drawer,
  Empty,
  Flex,
  Form,
  Row,
  Skeleton,
  Space,
  Spin,
  Switch,
  Tag,
  Timeline,
  Tooltip,
  Typography,
} from 'antd';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { hubApi, type ScheduledTaskRunDTO } from '@/api/hubApi';
import { ConfirmModal } from '@/components/common/ConfirmModal';
import { useAuthStore } from '@/stores/useAuthStore';
import { useChatStore } from '@/stores/useChatStore';
import { L, type ScheduledTaskItem } from '@/types/domain';

export function SchedulerModule() {
  const { t } = useTranslation();
  const { message } = AntdApp.useApp();
  const locale = useAuthStore((s) => s.locale);
  const accessToken = useAuthStore((s) => s.accessToken);
  const tenantId = useAuthStore((s) => s.tenantId);

  const selectSession = useChatStore((s) => s.selectSession);
  const refreshSessionsAndDossiers = useChatStore((s) => s.refreshSessionsAndDossiers);

  const [tasks, setTasks] = useState<ScheduledTaskItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [createForm] = Form.useForm<{
    name: string;
    cronExpr: string;
    prompt: string;
    deliverWechat: boolean;
    saveDossier: boolean;
  }>();
  const [historyTask, setHistoryTask] = useState<ScheduledTaskItem | null>(null);
  const [runs, setRuns] = useState<ScheduledTaskRunDTO[]>([]);
  const [runsLoading, setRunsLoading] = useState(false);
  const [runningTaskId, setRunningTaskId] = useState<string | null>(null);
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);

  const loadTasks = useCallback(() => {
    if (!accessToken) {
      setTasks([]);
      setLoadError(false);
      return;
    }
    setLoading(true);
    setLoadError(false);
    void hubApi
      .listScheduledTasks(accessToken, tenantId)
      .then((rows) => {
        setTasks(
          rows.map((r) => ({
            id: r.id,
            name: { zh: r.name, en: r.name },
            cronExpr: r.cron_expr,
            cronHuman: { zh: r.cron_expr, en: r.cron_expr },
            prompt: { zh: r.prompt, en: r.prompt },
            deliverWechat: r.deliver_wechat,
            saveDossier: r.save_dossier,
            enabled: r.enabled,
            nextRun: r.next_run,
            lastStatus: 'succeeded',
          })),
        );
      })
      .catch(() => setLoadError(true))
      .finally(() => setLoading(false));
  }, [accessToken, tenantId]);

  useEffect(() => {
    loadTasks();
  }, [loadTasks]);

  const openHistory = (task: ScheduledTaskItem) => {
    setHistoryTask(task);
    if (!accessToken) return;
    setRunsLoading(true);
    void hubApi
      .listScheduledTaskRuns(accessToken, task.id, tenantId)
      .then((list) => setRuns(list))
      .catch(() => setRuns([]))
      .finally(() => setRunsLoading(false));
  };

  const handleRunNow = async (task: ScheduledTaskItem) => {
    if (!accessToken) return;
    setRunningTaskId(task.id);
    const hide = message.loading(t('schedulerPage.runningNow'), 0);
    try {
      const run = await hubApi.runScheduledTaskNow(accessToken, task.id, tenantId);
      await refreshSessionsAndDossiers();
      if (run.status === 'succeeded') {
        void message.success(t('schedulerPage.runNowSuccess', { sec: run.duration_sec }));
        if (run.session_id) {
          selectSession(run.session_id);
        }
      } else {
        void message.error(run.error_message || t('schedulerPage.runStatusFailed'));
      }
    } catch (err: unknown) {
      void message.error(err instanceof Error ? err.message : t('common.actionFailed'));
    } finally {
      hide();
      setRunningTaskId(null);
    }
  };

  const cronPresets = [
    { expr: '30 8 * * *', label: t('schedulerPage.cronPresetDaily') },
    { expr: '0 9 * * 1', label: t('schedulerPage.cronPresetWeekly') },
    { expr: '0 9 1 * *', label: t('schedulerPage.cronPresetMonthly') },
  ];

  return (
    <div className="dsh-module-wrap">
      {/* Clean Page Header */}
      <Flex align="flex-start" justify="space-between" wrap gap={12} style={{ marginBottom: 20 }}>
        <div style={{ minWidth: 0 }}>
          <Flex align="center" gap={8}>
            <Typography.Title level={4} style={{ margin: 0 }}>
              {t('schedulerPage.title')}
            </Typography.Title>
            {!loading && (
              <Tag className="tabular-nums" style={{ marginInlineEnd: 0 }}>
                {tasks.length}
              </Tag>
            )}
          </Flex>
          <Typography.Text type="secondary" style={{ fontSize: 13, display: 'block', marginTop: 4 }}>
            {t('schedulerPage.subtitle')}
          </Typography.Text>
        </div>
        <Space size={8}>
          <Tooltip title={t('common.refresh')}>
            <Button
              aria-label={t('common.refresh')}
              icon={<ReloadOutlined spin={loading} />}
              onClick={loadTasks}
            />
          </Tooltip>
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setCreateOpen(true)}>
            {t('schedulerPage.createTask')}
          </Button>
        </Space>
      </Flex>

      {loadError && (
        <Alert
          type="error"
          showIcon
          title={t('common.loadFailed')}
          style={{ marginBottom: 16 }}
          action={
            <Button size="small" onClick={loadTasks}>
              {t('common.retry')}
            </Button>
          }
        />
      )}

      {/* Clean 2-Column Card Grid */}
      <Row gutter={[16, 16]}>
        {loading && tasks.length === 0
          ? [1, 2].map((sk) => (
              <Col xs={24} md={12} key={`task_sk_${sk}`}>
                <div className="dsh-assist-card">
                  <Skeleton active paragraph={{ rows: 3 }} />
                </div>
              </Col>
            ))
          : tasks.map((row) => {
          const isRunning = runningTaskId === row.id;
          return (
            <Col xs={24} md={12} key={row.id}>
              <div className="dsh-assist-card">
                <Flex align="flex-start" justify="space-between" gap={12}>
                  <Flex align="center" gap={12} style={{ minWidth: 0 }}>
                    <span
                      className={`dsh-assist-icon-tile ${row.enabled ? 'is-primary' : 'is-neutral'}`}
                      aria-hidden="true"
                    >
                      <ClockCircleOutlined />
                    </span>
                    <div style={{ minWidth: 0 }}>
                      <Typography.Text
                        strong
                        ellipsis={{ tooltip: L(locale, row.name) }}
                        style={{ display: 'block', fontSize: 14.5 }}
                      >
                        {L(locale, row.name)}
                      </Typography.Text>
                      <Typography.Text
                        type="secondary"
                        ellipsis
                        style={{ fontSize: 12, display: 'block', marginTop: 2 }}
                      >
                        {L(locale, row.cronHuman)}
                      </Typography.Text>
                    </div>
                  </Flex>

                  <Switch
                    size="small"
                    style={{ flexShrink: 0, marginTop: 2 }}
                    checked={row.enabled}
                    onChange={(checked) => {
                      setTasks((prev) => prev.map((it) => (it.id === row.id ? { ...it, enabled: checked } : it)));
                      if (accessToken) {
                        void hubApi
                          .toggleScheduledTask(accessToken, row.id, checked, tenantId)
                          .then((res) => {
                            if (res.next_run) {
                              setTasks((prev) =>
                                prev.map((it) => (it.id === row.id ? { ...it, nextRun: res.next_run! } : it)),
                              );
                            }
                          })
                          .catch(() => undefined);
                      }
                      void message.success(t('common.savedSuccess'));
                    }}
                  />
                </Flex>

                <div className="dsh-assist-card-meta">
                  <div className="dsh-task-prompt">{L(locale, row.prompt)}</div>

                  <Flex align="center" justify="space-between" wrap gap={8} style={{ marginTop: 12 }}>
                    <Space size={6} wrap>
                      {row.saveDossier && (
                        <Tag icon={<FolderOpenOutlined />} style={{ marginInlineEnd: 0, fontSize: 11.5 }}>
                          {t('schedulerPage.deliverDossier')}
                        </Tag>
                      )}
                      {row.deliverWechat && (
                        <Tag icon={<WechatOutlined />} style={{ marginInlineEnd: 0, fontSize: 11.5 }}>
                          {t('schedulerPage.deliverWechat')}
                        </Tag>
                      )}
                    </Space>

                    <Typography.Text type="secondary" className="tabular-nums" style={{ fontSize: 12 }}>
                      {t('schedulerPage.nextRun')}: {row.nextRun}
                    </Typography.Text>
                  </Flex>
                </div>

                <div className="dsh-assist-card-foot">
                  <Badge
                    status={isRunning ? 'processing' : row.enabled ? 'success' : 'default'}
                    text={
                      <span style={{ fontSize: 12, color: 'var(--ant-color-text-secondary)' }}>
                        {isRunning
                          ? t('schedulerPage.runStatusRunning')
                          : row.enabled
                            ? t('schedulerPage.lastSucceeded')
                            : t('common.paused')}
                      </span>
                    }
                  />

                  <Space size={2}>
                    <Button
                      size="small"
                      type="text"
                      icon={<PlayCircleOutlined />}
                      loading={isRunning}
                      onClick={() => void handleRunNow(row)}
                    >
                      {t('schedulerPage.runNow')}
                    </Button>
                    <Button
                      size="small"
                      type="text"
                      icon={<HistoryOutlined />}
                      onClick={() => openHistory(row)}
                    >
                      {t('schedulerPage.runHistory')}
                    </Button>
                    <Button
                      size="small"
                      type="text"
                      danger
                      aria-label={t('common.delete')}
                      icon={<DeleteOutlined />}
                      onClick={() => setDeleteTargetId(row.id)}
                    />
                  </Space>
                </div>
              </div>
            </Col>
          );
        })}

        {/* Add New Task Card */}
        <Col xs={24} md={12}>
          <button
            type="button"
            className="dsh-assist-card dsh-assist-card--add"
            onClick={() => setCreateOpen(true)}
          >
            <span className="dsh-assist-add-icon" aria-hidden="true">
              <PlusOutlined />
            </span>
            <Typography.Text strong style={{ fontSize: 14 }}>
              {t('schedulerPage.createTask')}
            </Typography.Text>
            <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
              {t('schedulerPage.addCardDesc')}
            </Typography.Text>
          </button>
        </Col>
      </Row>

      <ModalForm<{ name: string; cronExpr: string; prompt: string; deliverWechat: boolean; saveDossier: boolean }>
        form={createForm}
        title={t('schedulerPage.createTask')}
        open={createOpen}
        onOpenChange={setCreateOpen}
        width={540}
        modalProps={{ centered: true, destroyOnHidden: true, mask: { closable: false } }}
        initialValues={{ cronExpr: '30 8 * * *', deliverWechat: true, saveDossier: true }}
        onFinish={async (vals) => {
          if (!accessToken) return false;
          try {
            const res = await hubApi.createScheduledTask(
              accessToken,
              {
                name: vals.name,
                cron_expr: vals.cronExpr,
                prompt: vals.prompt,
                deliver_wechat: vals.deliverWechat,
                save_dossier: vals.saveDossier,
              },
              tenantId,
            );
            setTasks((prev) => [
              {
                id: res.id,
                name: { zh: vals.name, en: vals.name },
                cronExpr: vals.cronExpr,
                cronHuman: { zh: vals.cronExpr, en: vals.cronExpr },
                prompt: { zh: vals.prompt, en: vals.prompt },
                deliverWechat: vals.deliverWechat,
                saveDossier: vals.saveDossier,
                enabled: true,
                nextRun: res.next_run,
                lastStatus: 'succeeded',
              },
              ...prev,
            ]);
            void message.success(t('common.savedSuccess'));
            return true;
          } catch (err: unknown) {
            void message.error(err instanceof Error ? err.message : t('common.actionFailed'));
            return false;
          }
        }}
      >
        <ProFormText
          name="name"
          label={t('schedulerPage.taskNameLabel')}
          placeholder={t('schedulerPage.taskNamePlaceholder')}
          rules={[{ required: true }]}
        />
        <ProFormText
          name="cronExpr"
          label={t('schedulerPage.cronExpr')}
          fieldProps={{ spellCheck: false }}
          extra={
            <div>
              <div>{t('schedulerPage.cronHint')}</div>
              <Flex wrap gap={6} style={{ marginTop: 6 }}>
                {cronPresets.map((preset) => (
                  <button
                    key={preset.expr}
                    type="button"
                    className="dsh-cron-pill"
                    onClick={() => createForm.setFieldValue('cronExpr', preset.expr)}
                  >
                    <ClockCircleOutlined style={{ fontSize: 11 }} />
                    <span>{preset.label}</span>
                  </button>
                ))}
              </Flex>
            </div>
          }
          rules={[{ required: true }]}
        />
        <ProFormTextArea name="prompt" label={t('schedulerPage.promptLabel')} rules={[{ required: true }]} />
        <ProFormSwitch name="saveDossier" label={t('schedulerPage.deliverDossier')} />
        <ProFormSwitch name="deliverWechat" label={t('schedulerPage.deliverWechat')} />
      </ModalForm>

      <Drawer
        open={Boolean(historyTask)}
        title={historyTask ? L(locale, historyTask.name) : ''}
        onClose={() => setHistoryTask(null)}
        size="default"
      >
        {runsLoading ? (
          <Flex justify="center" style={{ padding: '48px 0' }}>
            <Spin />
          </Flex>
        ) : runs.length === 0 ? (
          <Empty description={t('schedulerPage.emptyRuns')} style={{ marginTop: 48 }} />
        ) : (
          <Timeline
            items={runs.map((run) => {
              const isOk = run.status === 'succeeded';
              const isRun = run.status === 'running';
              return {
                key: run.id,
                color: isOk ? 'green' : isRun ? 'blue' : 'red',
                children: (
                  <div>
                    <Flex align="center" justify="space-between" gap={8}>
                      <Badge
                        status={isOk ? 'success' : isRun ? 'processing' : 'error'}
                        text={
                          <span className="tabular-nums" style={{ fontSize: 12.5 }}>
                            {run.started_at} ·{' '}
                            {isOk
                              ? t('schedulerPage.runSuccessTime', { sec: String(run.duration_sec) })
                              : isRun
                                ? t('schedulerPage.runStatusRunning')
                                : t('schedulerPage.runStatusFailed')}
                          </span>
                        }
                      />
                      {run.session_id && (
                        <Button
                          type="link"
                          size="small"
                          icon={<MessageOutlined />}
                          style={{ padding: 0, height: 'auto', fontSize: 12 }}
                          onClick={() => {
                            const sid = run.session_id!;
                            setHistoryTask(null);
                            void refreshSessionsAndDossiers().then(() => selectSession(sid));
                          }}
                        >
                          {t('schedulerPage.openRunSession')}
                        </Button>
                      )}
                    </Flex>
                    {(run.summary_text || run.error_message) && (
                      <Typography.Paragraph
                        type={isOk ? 'secondary' : 'danger'}
                        style={{ fontSize: 12.5, marginTop: 6, marginBottom: 6 }}
                      >
                        {run.error_message || run.summary_text}
                      </Typography.Paragraph>
                    )}
                    <Space size={6} wrap>
                      {run.dossier_file_ids.length > 0 && (
                        <Tag icon={<FolderOpenOutlined />} style={{ fontSize: 11 }}>
                          {t('schedulerPage.deliverDossier')} ({run.dossier_file_ids.length})
                        </Tag>
                      )}
                      {run.delivered_wechat && (
                        <Tag color="success" icon={<WechatOutlined />} style={{ fontSize: 11 }}>
                          {t('schedulerPage.deliverWechat')}
                        </Tag>
                      )}
                    </Space>
                  </div>
                ),
              };
            })}
          />
        )}
      </Drawer>

      <ConfirmModal
        open={Boolean(deleteTargetId)}
        title={t('common.delete')}
        description={t('schedulerPage.deleteTaskConfirm')}
        confirmText={t('common.delete')}
        onCancel={() => setDeleteTargetId(null)}
        onConfirm={() => {
          if (!deleteTargetId || !accessToken) return;
          const id = deleteTargetId;
          setDeleteTargetId(null);
          void hubApi
            .deleteScheduledTask(accessToken, id, tenantId)
            .then(() => {
              setTasks((prev) => prev.filter((it) => it.id !== id));
              void message.success(t('common.actionSuccess'));
            })
            .catch((err: unknown) => message.error(err instanceof Error ? err.message : t('common.actionFailed')));
        }}
      />
    </div>
  );
}
