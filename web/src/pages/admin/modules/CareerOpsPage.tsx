import { ReloadOutlined, UploadOutlined } from '@ant-design/icons';
import {
  Alert,
  App as AntdApp,
  Button,
  Card,
  Col,
  Flex,
  Input,
  Popconfirm,
  Row,
  Skeleton,
  Statistic,
  Table,
  Tabs,
  Tag,
  Tooltip,
  Upload,
} from 'antd';
import type { TableProps, UploadFile, UploadProps } from 'antd';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { PageResult } from '@/api/client';
import {
  careerAdminApi,
  type CareerAdminJob,
  type CareerAdminImportJob,
  type CareerAdminNetworkVersion,
  type CareerAdminNetworkVersions,
  type CareerAdminSummary,
} from '@/api/careerAdminApi';
import type { CareerLexicon } from '@/api/careerApi';
import { useAuthStore } from '@/stores/useAuthStore';

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

export function CareerOpsPage() {
  const { t } = useTranslation();
  const { message } = AntdApp.useApp();
  const accessToken = useAuthStore((s) => s.accessToken);
  const tenantId = useAuthStore((s) => s.tenantId);
  const locale = useAuthStore((s) => s.locale);

  const [tab, setTab] = useState('overview');
  const [summary, setSummary] = useState<CareerAdminSummary | null>(null);
  const [versions, setVersions] = useState<CareerAdminNetworkVersions | null>(null);
  const [lexicon, setLexicon] = useState<CareerLexicon | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [publishing, setPublishing] = useState<string | null>(null);
  const [lexiconSearch, setLexiconSearch] = useState('');
  const [jobPage, setJobPage] = useState(1);
  const [imports, setImports] = useState<PageResult<CareerAdminImportJob> | null>(null);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [uploadList, setUploadList] = useState<UploadFile[]>([]);
  const [importVersion, setImportVersion] = useState('');
  const [startingImport, setStartingImport] = useState(false);
  const [jobs, setJobs] = useState<PageResult<CareerAdminJob> | null>(null);
  const [jobsLoading, setJobsLoading] = useState(false);
  const [jobsError, setJobsError] = useState<string | null>(null);
  const [jobQuery, setJobQuery] = useState('');
  const [jobSearchQuery, setJobSearchQuery] = useState('');
  const [jobSearchPage, setJobSearchPage] = useState(1);

  useEffect(() => {
    if (!accessToken) return undefined;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    void Promise.all([
      careerAdminApi.getSummary(accessToken, tenantId, controller.signal),
      careerAdminApi.getNetworkVersions(accessToken, tenantId, controller.signal),
      careerAdminApi.getLexicon(accessToken, tenantId, controller.signal),
      careerAdminApi.listImports(accessToken, tenantId, jobPage, 20, controller.signal),
    ])
      .then(([summaryResult, versionResult, lexiconResult, importResult]) => {
        if (controller.signal.aborted) return;
        setSummary(summaryResult);
        setVersions(versionResult);
        setLexicon(lexiconResult);
        setImports(importResult);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(errorMessage(err, t('admin.careerOps.loadError')));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [accessToken, tenantId, jobPage, reloadKey, t]);

  const hasActiveImport = Boolean(
    imports?.list.some((job) => job.status === 'pending' || job.status === 'running'),
  );
  useEffect(() => {
    if (!hasActiveImport || error || !accessToken) return undefined;
    const timer = window.setTimeout(() => setReloadKey((key) => key + 1), 4000);
    return () => window.clearTimeout(timer);
  }, [hasActiveImport, error, accessToken, imports]);

  useEffect(() => {
    if (tab !== 'jobs' || !accessToken) return undefined;
    const controller = new AbortController();
    setJobsLoading(true);
    setJobsError(null);
    void careerAdminApi
      .listJobs(accessToken, tenantId, {
        q: jobSearchQuery,
        page: jobSearchPage,
        page_size: 10,
      }, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setJobs(result);
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setJobsError(errorMessage(err, t('admin.careerOps.jobs.loadError')));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setJobsLoading(false);
      });
    return () => controller.abort();
  }, [tab, accessToken, tenantId, jobSearchQuery, jobSearchPage, reloadKey, t]);

  const handlePublish = async (version: string) => {
    if (!accessToken || publishing) return;
    setPublishing(version);
    try {
      const result = await careerAdminApi.publishNetworkVersion(accessToken, tenantId, version);
      setVersions(result);
      void message.success(t('admin.careerOps.networks.publishSuccess', { version }));
      setReloadKey((key) => key + 1);
    } catch (err: unknown) {
      void message.error(errorMessage(err, t('admin.careerOps.networks.publishError')));
    } finally {
      setPublishing(null);
    }
  };

  const handleStartImport = async () => {
    if (!accessToken || !importFile || !importVersion.trim() || startingImport) return;
    setStartingImport(true);
    try {
      await careerAdminApi.startImport(
        accessToken,
        tenantId,
        importFile,
        importVersion.trim(),
      );
      void message.success(t('admin.careerOps.imports.startSuccess'));
      setImportFile(null);
      setUploadList([]);
      setImportVersion('');
      setJobPage(1);
      setReloadKey((key) => key + 1);
    } catch (err: unknown) {
      void message.error(errorMessage(err, t('admin.careerOps.imports.startError')));
    } finally {
      setStartingImport(false);
    }
  };

  const beforeImportUpload: UploadProps['beforeUpload'] = (file) => {
    if (!file.name.toLowerCase().endsWith('.xlsx')) {
      void message.error(t('admin.careerOps.imports.xlsxOnly'));
      return Upload.LIST_IGNORE;
    }
    if (file.size > 64 * 1024 * 1024) {
      void message.error(t('admin.careerOps.imports.tooLarge'));
      return Upload.LIST_IGNORE;
    }
    setImportFile(file);
    setUploadList([{ uid: file.uid, name: file.name, status: 'done' }]);
    return false;
  };

  const removeImportFile = () => {
    setImportFile(null);
    setUploadList([]);
    return false;
  };

  const formatDate = (value: string) => {
    if (!value) return t('admin.careerOps.networks.unknown');
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return new Intl.DateTimeFormat(locale === 'en-US' ? 'en-US' : 'zh-CN', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(date);
  };

  const networkColumns: TableProps<CareerAdminNetworkVersion>['columns'] = [
    {
      title: t('admin.careerOps.networks.version'),
      dataIndex: 'version',
      key: 'version',
      fixed: 'left',
      render: (value: string, record) =>
        record.warnings.length > 0 ? (
          <Tooltip title={record.warnings.join(' · ')}>
            <span>{value}</span>
          </Tooltip>
        ) : (
          value
        ),
    },
    {
      title: t('admin.careerOps.networks.status'),
      key: 'status',
      render: (_, record) =>
        record.active ? (
          <Tag color="success">{t('admin.careerOps.networks.active')}</Tag>
        ) : (
          <Tag>{t('admin.careerOps.networks.inactive')}</Tag>
        ),
    },
    {
      title: t('admin.careerOps.networks.createdAt'),
      dataIndex: 'created_at',
      key: 'created_at',
      render: (value: string) => formatDate(value),
    },
    {
      title: t('admin.careerOps.networks.input'),
      dataIndex: 'input_file_name',
      key: 'input_file_name',
      ellipsis: true,
    },
    {
      title: t('admin.careerOps.networks.rows'),
      dataIndex: 'input_row_count',
      key: 'input_row_count',
    },
    {
      title: t('admin.careerOps.networks.occupations'),
      dataIndex: 'occupation_count',
      key: 'occupation_count',
    },
    {
      title: t('admin.careerOps.networks.edges'),
      dataIndex: 'edge_count',
      key: 'edge_count',
    },
    {
      title: t('admin.careerOps.networks.postings'),
      dataIndex: 'postings_count',
      key: 'postings_count',
    },
    {
      title: t('admin.careerOps.networks.skills'),
      dataIndex: 'skill_count',
      key: 'skill_count',
    },
    {
      title: t('admin.careerOps.networks.lexicon'),
      dataIndex: 'lexicon_version',
      key: 'lexicon_version',
    },
    {
      title: t('admin.careerOps.networks.action'),
      key: 'action',
      fixed: 'right',
      render: (_, record) =>
        record.active ? (
          <Tag color="green">{t('admin.careerOps.networks.active')}</Tag>
        ) : (
          <Popconfirm
            title={t('admin.careerOps.networks.publishConfirmTitle', { version: record.version })}
            description={t('admin.careerOps.networks.publishConfirmDesc')}
            okText={t('admin.careerOps.networks.publish')}
            cancelText={t('common.cancel')}
            onConfirm={() => void handlePublish(record.version)}
          >
            <Button size="small" type="primary" loading={publishing === record.version}>
              {t('admin.careerOps.networks.publish')}
            </Button>
          </Popconfirm>
        ),
    },
  ];

  const importColumns: TableProps<CareerAdminImportJob>['columns'] = [
    {
      title: t('admin.careerOps.imports.version'),
      dataIndex: 'version',
      key: 'version',
    },
    {
      title: t('admin.careerOps.imports.statusLabel'),
      dataIndex: 'status',
      key: 'status',
      render: (value: CareerAdminImportJob['status']) => {
        const color =
          value === 'succeeded'
            ? 'success'
            : value === 'failed'
              ? 'error'
              : value === 'running'
                ? 'processing'
                : 'default';
        return <Tag color={color}>{t(`admin.careerOps.imports.status.${value}`)}</Tag>;
      },
    },
    {
      title: t('admin.careerOps.imports.inputFile'),
      dataIndex: 'input_file_name',
      key: 'input_file_name',
      ellipsis: true,
    },
    {
      title: t('admin.careerOps.imports.createdAt'),
      dataIndex: 'created_at',
      key: 'created_at',
      render: (value: string) => formatDate(value),
    },
    {
      title: t('admin.careerOps.imports.finishedAt'),
      dataIndex: 'finished_at',
      key: 'finished_at',
      render: (value: string | null) => formatDate(value ?? ''),
    },
    {
      title: t('admin.careerOps.imports.error'),
      dataIndex: 'error_message',
      key: 'error_message',
      ellipsis: true,
    },
  ];

  const jobColumns: TableProps<CareerAdminJob>['columns'] = [
    {
      title: t('admin.careerOps.jobs.titleColumn'),
      dataIndex: 'title',
      key: 'title',
      render: (value: string) => value || t('admin.careerOps.jobs.unknown'),
    },
    {
      title: t('admin.careerOps.jobs.company'),
      dataIndex: 'company',
      key: 'company',
      render: (value: string) => value || t('admin.careerOps.jobs.unknown'),
    },
    {
      title: t('admin.careerOps.jobs.recruitmentType'),
      key: 'recruitment_type',
      render: (_, record) =>
        record.recruitment_types.length
          ? record.recruitment_types.join(' / ')
          : record.recruitment_type || t('admin.careerOps.jobs.unknown'),
    },
    {
      title: t('admin.careerOps.jobs.cities'),
      key: 'cities',
      render: (_, record) =>
        record.cities.length ? record.cities.join(' / ') : t('admin.careerOps.jobs.unknown'),
    },
    {
      title: t('admin.careerOps.jobs.education'),
      dataIndex: 'education_min',
      key: 'education_min',
      render: (value: string) => value || t('admin.careerOps.jobs.unknown'),
    },
    {
      title: t('admin.careerOps.jobs.salary'),
      dataIndex: 'salary_text',
      key: 'salary_text',
      render: (value: string) => value || t('admin.careerOps.jobs.unknown'),
    },
    {
      title: t('admin.careerOps.jobs.skills'),
      key: 'skills',
      render: (_, record) =>
        record.skills.length
          ? record.skills.map((skill) => skill.name).join(' / ')
          : t('admin.careerOps.jobs.unknown'),
    },
    {
      title: t('admin.careerOps.jobs.action'),
      key: 'action',
      render: (_, record) => {
        const href = /^https?:\/\//i.test(record.apply_url) ? record.apply_url : '';
        return href ? (
          <a href={href} target="_blank" rel="noreferrer">
            {t('admin.careerOps.jobs.open')}
          </a>
        ) : (
          t('admin.careerOps.jobs.unknown')
        );
      },
    },
  ];

  const lexiconRows = useMemo(() => {
    const skills = lexicon?.skills ?? [];
    const query = lexiconSearch.trim().toLowerCase();
    if (!query) return skills;
    return skills.filter((skill) =>
      [skill.code, skill.name, skill.category].some((value) => value.toLowerCase().includes(query)),
    );
  }, [lexicon, lexiconSearch]);

  const lexiconColumns: TableProps<CareerLexicon['skills'][number]>['columns'] = [
    { title: t('admin.careerOps.lexicon.code'), dataIndex: 'code', key: 'code' },
    { title: t('admin.careerOps.lexicon.name'), dataIndex: 'name', key: 'name' },
    { title: t('admin.careerOps.lexicon.category'), dataIndex: 'category', key: 'category' },
    {
      title: t('admin.careerOps.lexicon.type'),
      key: 'type',
      render: (_, record) =>
        record.general ? (
          <Tag>{t('admin.careerOps.lexicon.general')}</Tag>
        ) : (
          <Tag color="blue">{t('admin.careerOps.lexicon.professional')}</Tag>
        ),
    },
  ];

  if (loading && !summary) return <Skeleton active paragraph={{ rows: 8 }} />;
  if (error && !summary) {
    return (
      <Alert
        type="error"
        showIcon
        message={t('admin.careerOps.loadError')}
        description={error}
        action={
          <Button size="small" onClick={() => setReloadKey((key) => key + 1)}>
            {t('admin.careerOps.retry')}
          </Button>
        }
      />
    );
  }

  return (
    <Flex vertical gap={16}>
      <Flex justify="space-between" align="flex-start" gap={12} wrap="wrap">
        <div>
          <div style={{ fontSize: 22, fontWeight: 600 }}>{t('admin.careerOps.title')}</div>
          <div style={{ color: 'var(--ant-color-text-secondary)', marginTop: 4 }}>
            {t('admin.careerOps.description')}
          </div>
        </div>
        <Button
          icon={<ReloadOutlined />}
          loading={loading}
          onClick={() => setReloadKey((key) => key + 1)}
        >
          {t('admin.careerOps.refresh')}
        </Button>
      </Flex>

      {error ? <Alert type="error" showIcon message={error} /> : null}

      <Tabs
        activeKey={tab}
        onChange={setTab}
        items={[
          {
            key: 'overview',
            label: t('admin.careerOps.tabs.overview'),
            children: summary ? (
              <Flex vertical gap={16}>
                <Flex gap={12} wrap="wrap">
                  {[
                    { label: t('admin.careerOps.overview.students'), value: summary.students },
                    { label: t('admin.careerOps.overview.resumes'), value: summary.resumes },
                    { label: t('admin.careerOps.overview.assessments'), value: summary.assessments },
                    { label: t('admin.careerOps.overview.recommendations'), value: summary.recommendations },
                    { label: t('admin.careerOps.overview.coachRuns'), value: summary.coach_runs },
                  ].map((item) => (
                    <Card key={item.label} size="small" style={{ minWidth: 150, flex: '1 1 150px' }}>
                      <Statistic title={item.label} value={item.value} />
                    </Card>
                  ))}
                </Flex>
                <Card size="small" title={t('admin.careerOps.overview.networkTitle')}>
                  <Row gutter={[16, 16]}>
                    <Col xs={24} sm={12} lg={8}>
                      <Statistic
                        title={t('admin.careerOps.overview.networkVersion')}
                        value={summary.network_version || '—'}
                      />
                    </Col>
                    <Col xs={24} sm={12} lg={8}>
                      <Statistic
                        title={t('admin.careerOps.overview.lexiconVersion')}
                        value={summary.lexicon_version || '—'}
                      />
                    </Col>
                    <Col xs={12} sm={6} lg={4}>
                      <Statistic title={t('admin.careerOps.overview.occupations')} value={summary.occupation_count} />
                    </Col>
                    <Col xs={12} sm={6} lg={4}>
                      <Statistic title={t('admin.careerOps.overview.edges')} value={summary.edge_count} />
                    </Col>
                    <Col xs={12} sm={6} lg={4}>
                      <Statistic title={t('admin.careerOps.overview.jobs')} value={summary.job_count} />
                    </Col>
                    <Col xs={12} sm={6} lg={4}>
                      <Statistic title={t('admin.careerOps.overview.skills')} value={summary.skill_count} />
                    </Col>
                  </Row>
                </Card>
              </Flex>
            ) : null,
          },
          {
            key: 'networks',
            label: t('admin.careerOps.tabs.networks'),
            children: (
              <Flex vertical gap={12}>
                <div style={{ color: 'var(--ant-color-text-secondary)' }}>
                  {t('admin.careerOps.networks.description')}
                </div>
                <Table<CareerAdminNetworkVersion>
                  rowKey="version"
                  size="small"
                  loading={loading}
                  columns={networkColumns}
                  dataSource={versions?.versions ?? []}
                  pagination={false}
                  scroll={{ x: 1300 }}
                  locale={{ emptyText: t('admin.careerOps.networks.empty') }}
                />
              </Flex>
            ),
          },
          {
            key: 'imports',
            label: t('admin.careerOps.tabs.imports'),
            children: (
              <Flex vertical gap={16}>
                <Card size="small" title={t('admin.careerOps.imports.title')}>
                  <Flex vertical gap={12}>
                    <div style={{ color: 'var(--ant-color-text-secondary)' }}>
                      {t('admin.careerOps.imports.description')}
                    </div>
                    <Flex gap={16} wrap="wrap" align="flex-end">
                      <div>
                        <div style={{ marginBottom: 4 }}>{t('admin.careerOps.imports.fileLabel')}</div>
                        <Upload
                          accept=".xlsx"
                          maxCount={1}
                          fileList={uploadList}
                          beforeUpload={beforeImportUpload}
                          onRemove={removeImportFile}
                        >
                          <Button icon={<UploadOutlined />}>
                            {t('admin.careerOps.imports.chooseFile')}
                          </Button>
                        </Upload>
                      </div>
                      <div style={{ minWidth: 260 }}>
                        <div style={{ marginBottom: 4 }}>{t('admin.careerOps.imports.versionLabel')}</div>
                        <Input
                          value={importVersion}
                          placeholder={t('admin.careerOps.imports.versionPlaceholder')}
                          onChange={(event) => setImportVersion(event.target.value)}
                        />
                        <div
                          style={{
                            marginTop: 4,
                            color: 'var(--ant-color-text-secondary)',
                            fontSize: 12,
                          }}
                        >
                          {t('admin.careerOps.imports.versionHint')}
                        </div>
                      </div>
                      <Button
                        type="primary"
                        loading={startingImport}
                        disabled={!importFile || !importVersion.trim()}
                        onClick={() => void handleStartImport()}
                      >
                        {startingImport
                          ? t('admin.careerOps.imports.starting')
                          : t('admin.careerOps.imports.start')}
                      </Button>
                    </Flex>
                  </Flex>
                </Card>
                <div style={{ fontWeight: 600 }}>{t('admin.careerOps.imports.listTitle')}</div>
                <Table<CareerAdminImportJob>
                  rowKey="id"
                  size="small"
                  loading={loading}
                  columns={importColumns}
                  dataSource={imports?.list ?? []}
                  locale={{ emptyText: t('admin.careerOps.imports.empty') }}
                  pagination={{
                    current: jobPage,
                    pageSize: 20,
                    total: imports?.total ?? 0,
                    showSizeChanger: false,
                    onChange: (page) => setJobPage(page),
                  }}
                  expandable={{
                    rowExpandable: (record) =>
                      Boolean(record.error_message || record.log_text),
                    expandedRowRender: (record) => (
                      <Flex vertical gap={8}>
                        {record.error_message ? (
                          <Alert type="error" showIcon message={record.error_message} />
                        ) : null}
                        {record.log_text ? (
                          <div>
                            <div style={{ fontWeight: 600, marginBottom: 4 }}>
                              {t('admin.careerOps.imports.logLabel')}
                            </div>
                            <pre
                              style={{
                                margin: 0,
                                whiteSpace: 'pre-wrap',
                                wordBreak: 'break-word',
                                maxHeight: 240,
                                overflow: 'auto',
                              }}
                            >
                              {record.log_text}
                            </pre>
                          </div>
                        ) : null}
                      </Flex>
                    ),
                  }}
                />
              </Flex>
            ),
          },
          {
            key: 'jobs',
            label: t('admin.careerOps.tabs.jobs'),
            children: (
              <Flex vertical gap={12}>
                <div style={{ color: 'var(--ant-color-text-secondary)' }}>
                  {t('admin.careerOps.jobs.description')}
                </div>
                <Input.Search
                  allowClear
                  enterButton
                  value={jobQuery}
                  placeholder={t('admin.careerOps.jobs.searchPlaceholder')}
                  onChange={(event) => setJobQuery(event.target.value)}
                  onSearch={(value) => {
                    setJobSearchQuery(value.trim());
                    setJobSearchPage(1);
                  }}
                  style={{ maxWidth: 480 }}
                />
                {jobsError ? <Alert type="error" showIcon message={jobsError} /> : null}
                <Table<CareerAdminJob>
                  rowKey="job_id"
                  size="small"
                  loading={jobsLoading}
                  columns={jobColumns}
                  dataSource={jobs?.list ?? []}
                  locale={{ emptyText: t('admin.careerOps.jobs.empty') }}
                  pagination={{
                    current: jobSearchPage,
                    pageSize: 10,
                    total: jobs?.total ?? 0,
                    showSizeChanger: false,
                    onChange: (page) => setJobSearchPage(page),
                  }}
                  scroll={{ x: 1200 }}
                />
              </Flex>
            ),
          },
          {
            key: 'lexicon',
            label: t('admin.careerOps.tabs.lexicon'),
            children: (
              <Flex vertical gap={12}>
                <div style={{ color: 'var(--ant-color-text-secondary)' }}>
                  {t('admin.careerOps.lexicon.description')}
                </div>
                <Input.Search
                  allowClear
                  value={lexiconSearch}
                  placeholder={t('admin.careerOps.lexicon.search')}
                  onChange={(event) => setLexiconSearch(event.target.value)}
                  style={{ maxWidth: 420 }}
                />
                <Table<CareerLexicon['skills'][number]>
                  rowKey="code"
                  size="small"
                  loading={loading}
                  columns={lexiconColumns}
                  dataSource={lexiconRows}
                  pagination={{ pageSize: 10, showSizeChanger: false }}
                  locale={{ emptyText: t('admin.careerOps.lexicon.empty') }}
                />
              </Flex>
            ),
          },
        ]}
      />
    </Flex>
  );
}
