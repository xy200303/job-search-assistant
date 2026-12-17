import {
  CheckCircleOutlined,
  DeleteOutlined,
  DownOutlined,
  EditOutlined,
  EyeOutlined,
  KeyOutlined,
  PlusOutlined,
  SafetyCertificateOutlined,
  SettingOutlined,
  StopOutlined,
} from '@ant-design/icons';
import {
  Alert,
  App as AntdApp,
  Button,
  Card,
  Checkbox,
  Col,
  Descriptions,
  Drawer,
  Dropdown,
  Flex,
  Form,
  Input,
  InputNumber,
  Modal,
  Radio,
  Row,
  Select,
  Skeleton,
  Space,
  Switch,
  Tabs,
  Tag,
  Tooltip,
  Tree,
  Typography,
} from 'antd';
import type { DataNode } from 'antd/es/tree';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { hubApi } from '@/api/hubApi';
import { EnterpriseFormDrawer } from '@/components/admin/EnterpriseFormDrawer';
import { EnterpriseTable } from '@/components/admin/EnterpriseTable';
import { ConfirmModal } from '@/components/common/ConfirmModal';
import { useUrlTableState } from '@/hooks/useUrlTableState';
import { useAuthStore } from '@/stores/useAuthStore';
import {
  type BiText,
  L,
  type OrgNodeItem,
  type PostRow,
  type RoleItem,
  type UserRow,
  WORKSPACE_PERMS,
} from '@/types/domain';

/* ==========================================================================
   Tree Helpers
   ========================================================================== */

interface FlatOrgRow {
  key: string;
  parentKey: string | null;
  code: string;
  unitType: OrgNodeItem['unitType'];
  name: OrgNodeItem['name'];
}

function toTreeData(nodes: OrgNodeItem[], locale: 'zh-CN' | 'en-US'): DataNode[] {
  return nodes.map((n) => ({
    key: n.key,
    title: `${L(locale, n.name)} (${n.code})`,
    children: n.children ? toTreeData(n.children, locale) : undefined,
  }));
}

function flattenOrgRows(nodes: OrgNodeItem[], parentKey: string | null = null): FlatOrgRow[] {
  const res: FlatOrgRow[] = [];
  for (const n of nodes) {
    res.push({
      key: n.key,
      parentKey,
      code: n.code,
      unitType: n.unitType,
      name: n.name,
    });
    if (n.children) res.push(...flattenOrgRows(n.children, n.key));
  }
  return res;
}

function collectSubtreeKeys(nodes: OrgNodeItem[], targetKey: string): Set<string> {
  const result = new Set<string>();
  const walk = (list: OrgNodeItem[], collecting: boolean) => {
    for (const item of list) {
      const hit = collecting || item.key === targetKey;
      if (hit) result.add(item.key);
      if (item.children) walk(item.children, hit);
    }
  };
  walk(nodes, false);
  return result;
}

/* ==========================================================================
   1. Organization Hierarchy (/admin/system/orgs)
   ========================================================================== */

interface OrgFormValues {
  parentKey: string;
  name: string;
  code: string;
  unitType: OrgNodeItem['unitType'];
}

export function SysOrgsPage() {
  const { t } = useTranslation();
  const { message } = AntdApp.useApp();
  const locale = useAuthStore((s) => s.locale);
  const accessToken = useAuthStore((s) => s.accessToken);
  const tenantId = useAuthStore((s) => s.tenantId);

  const [orgTree, setOrgTree] = useState<OrgNodeItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedKey, setSelectedKey] = useState<string>('');
  const [treeSearch, setTreeSearch] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editingRow, setEditingRow] = useState<FlatOrgRow | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<FlatOrgRow | null>(null);

  const loadOrgUnits = useCallback(async () => {
    if (!accessToken) {
      setOrgTree([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const list = await hubApi.listOrgUnits(accessToken, tenantId);
      const map = new Map<string, OrgNodeItem>();
      for (const item of list) {
        map.set(item.id, {
          key: item.id,
          code: item.code,
          unitType: item.unit_type,
          name: { zh: item.name, en: item.name },
          children: [],
        });
      }
      const roots: OrgNodeItem[] = [];
      for (const item of list) {
        const node = map.get(item.id);
        if (!node) continue;
        if (item.parent_id && map.has(item.parent_id)) {
          map.get(item.parent_id)?.children?.push(node);
        } else {
          roots.push(node);
        }
      }
      const cleanTree = (nodes: OrgNodeItem[]): OrgNodeItem[] =>
        nodes.map((n) => ({
          ...n,
          children: n.children && n.children.length > 0 ? cleanTree(n.children) : undefined,
        }));
      const nextRoots = cleanTree(roots);
      setOrgTree(nextRoots);
      setSelectedKey((prev) => (prev && map.has(prev) ? prev : (nextRoots[0]?.key ?? '')));
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : t('err.network'));
    } finally {
      setLoading(false);
    }
  }, [accessToken, t, tenantId]);

  useEffect(() => {
    void loadOrgUnits();
  }, [loadOrgUnits]);

  const unitTypeLabel: Record<OrgNodeItem['unitType'], string> = {
    group: t('admin.system.unitGroup'),
    branch: t('admin.system.unitBranch'),
    dept: t('admin.system.unitDept'),
    project: t('admin.system.unitProject'),
  };

  const allOrgs = useMemo(() => flattenOrgRows(orgTree), [orgTree]);
  const subtreeKeys = useMemo(() => collectSubtreeKeys(orgTree, selectedKey), [orgTree, selectedKey]);

  const subtreeRows = useMemo(
    () => allOrgs.filter((r) => subtreeKeys.has(r.key)),
    [allOrgs, subtreeKeys],
  );

  const filteredTree = useMemo(() => {
    const kw = treeSearch.trim().toLowerCase();
    const full = toTreeData(orgTree, locale);
    if (!kw) return full;
    const filterNodes = (list: DataNode[]): DataNode[] => {
      const acc: DataNode[] = [];
      for (const n of list) {
        const children = n.children ? filterNodes(n.children) : undefined;
        const match = String(n.title).toLowerCase().includes(kw);
        if (match || (children && children.length > 0)) {
          acc.push({ ...n, children });
        }
      }
      return acc;
    };
    return filterNodes(full);
  }, [locale, orgTree, treeSearch]);

  return (
    <Row gutter={[16, 16]}>
      <Col xs={24} lg={7}>
        <Card size="small" title={t('admin.system.orgTreeTitle')}>
          <Input.Search
            allowClear
            aria-label={t('common.search')}
            value={treeSearch}
            placeholder={t('common.search')}
            style={{ marginBottom: 12 }}
            onChange={(e) => setTreeSearch(e.target.value)}
          />
          {loading && orgTree.length === 0 ? (
            <Skeleton active paragraph={{ rows: 5 }} />
          ) : (
            <Tree
              blockNode
              defaultExpandAll
              className="pm-org-tree"
              selectedKeys={[selectedKey]}
              onSelect={(keys) => {
                if (keys[0]) setSelectedKey(String(keys[0]));
              }}
              treeData={filteredTree}
            />
          )}
        </Card>
      </Col>

      <Col xs={24} lg={17}>
        <EnterpriseTable<FlatOrgRow>
          rowKey="key"
          data={subtreeRows}
          loading={loading}
          error={loadError}
          onRefresh={loadOrgUnits}
          headerTitle={t('admin.system.subOrgsTitle')}
          exportFileName="org_units"
          getCheckboxProps={(r) => ({ disabled: !r.parentKey })}
          filterFields={[
            { name: 'keyword', label: t('admin.system.orgName'), width: 175 },
            {
              name: 'unitType',
              label: t('admin.system.unitType'),
              type: 'select',
              options: [
                { value: 'group', label: unitTypeLabel.group },
                { value: 'branch', label: unitTypeLabel.branch },
                { value: 'dept', label: unitTypeLabel.dept },
                { value: 'project', label: unitTypeLabel.project },
              ],
            },
          ]}
          matchFilter={(row, filters) => {
            const kw = (filters.keyword ?? '').toLowerCase();
            if (
              kw &&
              !L(locale, row.name).toLowerCase().includes(kw) &&
              !row.code.toLowerCase().includes(kw)
            ) {
              return false;
            }
            if (filters.unitType && row.unitType !== filters.unitType) return false;
            return true;
          }}
          primaryAction={{
            label: t('admin.system.addOrg'),
            icon: <PlusOutlined />,
            onClick: () => {
              setEditingRow(null);
              setFormOpen(true);
            },
          }}
          onBatchDelete={(keys) => {
            if (!accessToken) return;
            const rootKeys = new Set(allOrgs.filter((o) => !o.parentKey).map((o) => o.key));
            const targetKeys = keys.filter((k) => !rootKeys.has(k));
            void Promise.all(targetKeys.map((id) => hubApi.deleteOrgUnit(accessToken, id, tenantId)))
              .then(async () => {
                await loadOrgUnits();
                void message.success(t('common.actionSuccess'));
              })
              .catch((err: unknown) =>
                message.error(err instanceof Error ? err.message : t('common.actionFailed')),
              );
          }}
          columns={[
            {
              title: t('admin.system.orgName'),
              key: 'name',
              minWidth: 200,
              render: (_, r) => <Typography.Text strong>{L(locale, r.name)}</Typography.Text>,
            },
            {
              title: t('common.code'),
              dataIndex: 'code',
              width: 145,
              render: (v: string) => <Typography.Text code>{v}</Typography.Text>,
            },
            {
              title: t('admin.system.unitType'),
              dataIndex: 'unitType',
              width: 135,
              render: (v: OrgNodeItem['unitType']) => (
                <Tag color={v === 'group' ? 'blue' : v === 'branch' ? 'geekblue' : v === 'project' ? 'cyan' : 'default'}>
                  {unitTypeLabel[v]}
                </Tag>
              ),
            },
            {
              title: t('common.actions'),
              key: 'actions',
              fixed: 'right',
              width: 150,
              render: (_, r) => (
                <Space size={4}>
                  <Button
                    size="small"
                    type="link"
                    icon={<EditOutlined />}
                    onClick={() => {
                      setEditingRow(r);
                      setFormOpen(true);
                    }}
                  >
                    {t('common.edit')}
                  </Button>
                  <Button
                    size="small"
                    danger
                    type="link"
                    disabled={!r.parentKey}
                    icon={<DeleteOutlined />}
                    onClick={() => setDeleteTarget(r)}
                  >
                    {t('common.delete')}
                  </Button>
                </Space>
              ),
            },
          ]}
        />
      </Col>

      <EnterpriseFormDrawer<OrgFormValues>
        open={formOpen}
        title={editingRow ? t('admin.system.editOrg') : t('admin.system.addOrg')}
        initialValues={
          editingRow
            ? {
                parentKey: editingRow.parentKey ?? '',
                name: L(locale, editingRow.name),
                code: editingRow.code,
                unitType: editingRow.unitType,
              }
            : {
                parentKey: selectedKey || allOrgs[0]?.key || '',
                unitType: 'project',
              }
        }
        onClose={() => setFormOpen(false)}
        onSubmit={async (vals) => {
          if (!accessToken) return false;
          try {
            if (editingRow) {
              await hubApi.updateOrgUnit(
                accessToken,
                editingRow.key,
                {
                  parent_id: editingRow.parentKey,
                  code: editingRow.code,
                  name: vals.name.trim(),
                  unit_type: vals.unitType,
                },
                tenantId,
              );
            } else {
              await hubApi.createOrgUnit(
                accessToken,
                {
                  parent_id: vals.parentKey || null,
                  code: vals.code.trim(),
                  name: vals.name.trim(),
                  unit_type: vals.unitType,
                },
                tenantId,
              );
            }
            await loadOrgUnits();
            void message.success(t('common.savedSuccess'));
            return true;
          } catch (err) {
            void message.error(err instanceof Error ? err.message : t('common.actionFailed'));
            return false;
          }
        }}
      >
        {!editingRow && (
          <Form.Item name="parentKey" label={t('admin.system.orgTreeTitle')} rules={[{ required: true }]}>
            <Select
              options={allOrgs.map((o) => ({
                value: o.key,
                label: `${L(locale, o.name)} (${o.code})`,
              }))}
            />
          </Form.Item>
        )}
        <Form.Item name="name" label={t('admin.system.orgName')} rules={[{ required: true }]}>
          <Input />
        </Form.Item>
        <Form.Item name="code" label={t('common.code')} rules={[{ required: true }]}>
          <Input spellCheck={false} disabled={Boolean(editingRow)} placeholder="P009" />
        </Form.Item>
        <Form.Item name="unitType" label={t('admin.system.unitType')} rules={[{ required: true }]}>
          <Select
            options={[
              ...(editingRow?.unitType === 'group' ? [{ value: 'group', label: unitTypeLabel.group }] : []),
              { value: 'branch', label: unitTypeLabel.branch },
              { value: 'dept', label: unitTypeLabel.dept },
              { value: 'project', label: unitTypeLabel.project },
            ]}
          />
        </Form.Item>
      </EnterpriseFormDrawer>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={t('common.deleteConfirmTitle')}
        description={t('common.deleteConfirmDesc')}
        confirmText={t('common.delete')}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (!deleteTarget || !accessToken) return;
          const targetKey = deleteTarget.key;
          const fallbackParent = deleteTarget.parentKey ?? allOrgs[0]?.key ?? '';
          setDeleteTarget(null);
          void hubApi
            .deleteOrgUnit(accessToken, targetKey, tenantId)
            .then(async () => {
              if (selectedKey === targetKey) setSelectedKey(fallbackParent);
              await loadOrgUnits();
              void message.success(t('common.actionSuccess'));
            })
            .catch((err: unknown) =>
              message.error(err instanceof Error ? err.message : t('common.actionFailed')),
            );
        }}
      />
    </Row>
  );
}

/* ==========================================================================
   2. Job Posts Management (/admin/system/posts)
   ========================================================================== */

interface PostFormValues {
  code: string;
  name: string;
  defaultRoles: string;
  sort: number;
  status: 'active' | 'disabled';
  remark: string;
}

export function SysPostsPage() {
  const { t } = useTranslation();
  const { message } = AntdApp.useApp();
  const locale = useAuthStore((s) => s.locale);
  const accessToken = useAuthStore((s) => s.accessToken);
  const tenantId = useAuthStore((s) => s.tenantId);

  const [posts, setPosts] = useState<PostRow[]>([]);
  const [roleChoices, setRoleChoices] = useState<Array<{ id: string; name: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editingRow, setEditingRow] = useState<PostRow | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<PostRow | null>(null);

  const loadPosts = useCallback(async () => {
    if (!accessToken) {
      setPosts([]);
      setRoleChoices([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const [roleRes, postRes] = await Promise.allSettled([
        hubApi.listRoles(accessToken, tenantId),
        hubApi.listPosts(accessToken, tenantId),
      ]);
      if (roleRes.status === 'fulfilled') {
        setRoleChoices(roleRes.value.map((r) => ({ id: r.id, name: r.name })));
      }
      if (postRes.status === 'fulfilled') {
        setPosts(
          (postRes.value.list ?? []).map((p) => ({
            id: p.id,
            code: p.code,
            name: { zh: p.name, en: p.name },
            defaultRoles: { zh: p.name, en: p.name },
            sort: p.sort_order,
            status: p.status === 'disabled' ? 'disabled' : 'active',
            remark: { zh: '', en: '' },
            updatedAt: '--',
          })),
        );
      } else {
        setLoadError(postRes.reason instanceof Error ? postRes.reason.message : t('err.network'));
      }
    } finally {
      setLoading(false);
    }
  }, [accessToken, t, tenantId]);

  useEffect(() => {
    void loadPosts();
  }, [loadPosts]);

  return (
    <>
      <EnterpriseTable<PostRow>
        rowKey="id"
        data={posts}
        loading={loading}
        error={loadError}
        onRefresh={loadPosts}
        exportFileName="job_posts"
        filterFields={[
          { name: 'name', label: t('admin.system.postName'), width: 185 },
          { name: 'code', label: t('common.code'), width: 175 },
          {
            name: 'status',
            label: t('common.status'),
            type: 'select',
            options: [
              { value: 'active', label: t('common.enabled') },
              { value: 'disabled', label: t('common.disabled') },
            ],
          },
        ]}
        matchFilter={(row, filters) => {
          const nm = (filters.name ?? '').toLowerCase();
          const cd = (filters.code ?? '').toLowerCase();
          if (nm && !L(locale, row.name).toLowerCase().includes(nm)) return false;
          if (cd && !row.code.toLowerCase().includes(cd)) return false;
          if (filters.status && row.status !== filters.status) return false;
          return true;
        }}
        primaryAction={{
          label: t('admin.system.addPost'),
          icon: <PlusOutlined />,
          onClick: () => {
            setEditingRow(null);
            setFormOpen(true);
          },
        }}
        onBatchDelete={(keys) => {
          if (!accessToken) return;
          void Promise.all(keys.map((id) => hubApi.deletePost(accessToken, id, tenantId)))
            .then(async () => {
              await loadPosts();
              void message.success(t('common.actionSuccess'));
            })
            .catch((err: unknown) =>
              message.error(err instanceof Error ? err.message : t('common.actionFailed')),
            );
        }}
        columns={[
          {
            title: t('common.code'),
            dataIndex: 'code',
            width: 145,
            render: (v: string) => <Typography.Text code>{v}</Typography.Text>,
          },
          {
            title: t('admin.system.postName'),
            key: 'name',
            width: 165,
            render: (_, r) => <Typography.Text strong>{L(locale, r.name)}</Typography.Text>,
          },
          {
            title: t('admin.system.defaultRoles'),
            key: 'roles',
            width: 175,
            render: (_, r) => <Tag color="processing">{L(locale, r.defaultRoles)}</Tag>,
          },
          {
            title: t('common.sort'),
            dataIndex: 'sort',
            width: 80,
            align: 'right',
            render: (v: number) => <span className="tabular-nums">{v}</span>,
          },
          {
            title: t('common.status'),
            key: 'status',
            width: 90,
            render: (_, r) => (
              <Switch
                size="small"
                checked={r.status === 'active'}
                onChange={(checked) => {
                  if (!accessToken) return;
                  const nextUiStatus = checked ? 'active' : 'disabled';
                  setPosts((prev) =>
                    prev.map((it) => (it.id === r.id ? { ...it, status: nextUiStatus } : it)),
                  );
                  void hubApi
                    .updatePost(
                      accessToken,
                      r.id,
                      {
                        code: r.code,
                        name: L(locale, r.name),
                        sort_order: r.sort,
                        status: checked ? 'enabled' : 'disabled',
                      },
                      tenantId,
                    )
                    .then(() => message.success(t('common.savedSuccess')))
                    .catch((err: unknown) => {
                      setPosts((prev) =>
                        prev.map((it) =>
                          it.id === r.id ? { ...it, status: checked ? 'disabled' : 'active' } : it,
                        ),
                      );
                      void message.error(err instanceof Error ? err.message : t('common.actionFailed'));
                    });
                }}
              />
            ),
          },
          {
            title: t('common.remark'),
            key: 'remark',
            ellipsis: { showTitle: false },
            render: (_, r) => {
              const txt = L(locale, r.remark);
              return txt ? <Tooltip title={txt}>{txt}</Tooltip> : '--';
            },
          },
          { title: t('common.updatedAt'), dataIndex: 'updatedAt', width: 150 },
          {
            title: t('common.actions'),
            key: 'actions',
            fixed: 'right',
            width: 150,
            render: (_, r) => (
              <Space size={4}>
                <Button
                  size="small"
                  type="link"
                  icon={<EditOutlined />}
                  onClick={() => {
                    setEditingRow(r);
                    setFormOpen(true);
                  }}
                >
                  {t('common.edit')}
                </Button>
                <Button
                  size="small"
                  danger
                  type="link"
                  icon={<DeleteOutlined />}
                  onClick={() => setDeleteTarget(r)}
                >
                  {t('common.delete')}
                </Button>
              </Space>
            ),
          },
        ]}
      />

      <EnterpriseFormDrawer<PostFormValues>
        open={formOpen}
        title={editingRow ? t('admin.system.editPost') : t('admin.system.addPost')}
        initialValues={
          editingRow
            ? {
                code: editingRow.code,
                name: L(locale, editingRow.name),
                defaultRoles: L(locale, editingRow.defaultRoles),
                sort: editingRow.sort,
                status: editingRow.status,
                remark: L(locale, editingRow.remark),
              }
            : {
                defaultRoles: roleChoices[0]?.name ?? '',
                sort: posts.length + 1,
                status: 'active',
              }
        }
        onClose={() => setFormOpen(false)}
        onSubmit={async (vals) => {
          if (!accessToken) return false;
          try {
            if (editingRow) {
              await hubApi.updatePost(
                accessToken,
                editingRow.id,
                {
                  code: editingRow.code,
                  name: vals.name.trim(),
                  sort_order: vals.sort,
                  status: vals.status === 'active' ? 'enabled' : 'disabled',
                },
                tenantId,
              );
            } else {
              const res = await hubApi.createPost(
                accessToken,
                { code: vals.code.trim(), name: vals.name.trim(), sort_order: vals.sort },
                tenantId,
              );
              if (vals.status === 'disabled') {
                await hubApi.updatePost(
                  accessToken,
                  res.id,
                  {
                    code: vals.code.trim(),
                    name: vals.name.trim(),
                    sort_order: vals.sort,
                    status: 'disabled',
                  },
                  tenantId,
                );
              }
            }
            await loadPosts();
            void message.success(t('common.savedSuccess'));
            return true;
          } catch (err) {
            void message.error(err instanceof Error ? err.message : t('common.actionFailed'));
            return false;
          }
        }}
      >
        <Form.Item name="code" label={t('common.code')} rules={[{ required: true }]}>
          <Input spellCheck={false} disabled={Boolean(editingRow)} placeholder="STEWARD_LEAD" />
        </Form.Item>
        <Form.Item name="name" label={t('admin.system.postName')} rules={[{ required: true }]}>
          <Input />
        </Form.Item>
        <Form.Item name="defaultRoles" label={t('admin.system.defaultRoles')} rules={[{ required: true }]}>
          <Select
            options={roleChoices.map((r) => ({
              value: r.name,
              label: r.name,
            }))}
          />
        </Form.Item>
        <Form.Item name="sort" label={t('common.sort')} rules={[{ required: true }]}>
          <InputNumber min={0} max={999} style={{ width: '100%' }} />
        </Form.Item>
        <Form.Item name="status" label={t('common.status')}>
          <Radio.Group
            options={[
              { value: 'active', label: t('common.enabled') },
              { value: 'disabled', label: t('common.disabled') },
            ]}
          />
        </Form.Item>
        <Form.Item name="remark" label={t('common.remark')}>
          <Input.TextArea rows={2} />
        </Form.Item>
      </EnterpriseFormDrawer>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={t('common.deleteConfirmTitle')}
        description={t('common.deleteConfirmDesc')}
        confirmText={t('common.delete')}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (!deleteTarget || !accessToken) return;
          const postId = deleteTarget.id;
          setDeleteTarget(null);
          void hubApi
            .deletePost(accessToken, postId, tenantId)
            .then(async () => {
              await loadPosts();
              void message.success(t('common.actionSuccess'));
            })
            .catch((err: unknown) =>
              message.error(err instanceof Error ? err.message : t('common.actionFailed')),
            );
        }}
      />
    </>
  );
}

/* ==========================================================================
   3. Enterprise Users Management (/admin/system/users)
   ========================================================================== */

interface UserFormValues {
  name: string;
  phone: string;
  orgKey: string;
  postCode: string;
  roleName: string;
  status: 'active' | 'disabled';
}

export function SysUsersPage() {
  const { t } = useTranslation();
  const { message } = AntdApp.useApp();
  const locale = useAuthStore((s) => s.locale);
  const accessToken = useAuthStore((s) => s.accessToken);
  const tenantId = useAuthStore((s) => s.tenantId);

  const [orgFilter, setOrgFilter] = useState<string>('');
  const [orgTreeData, setOrgTreeData] = useState<OrgNodeItem[]>([]);
  const [postChoices, setPostChoices] = useState<PostRow[]>([]);
  const [roleChoices, setRoleChoices] = useState<Array<{ id: string; name: string }>>([]);
  const [users, setUsers] = useState<UserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editingRow, setEditingRow] = useState<UserRow | null>(null);
  const [resetTarget, setResetTarget] = useState<UserRow | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<UserRow | null>(null);

  const loadUsers = useCallback(async () => {
    if (!accessToken) {
      setUsers([]);
      setOrgTreeData([]);
      setPostChoices([]);
      setRoleChoices([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const [orgRes, postRes, roleRes, userRes] = await Promise.allSettled([
        hubApi.listOrgUnits(accessToken, tenantId),
        hubApi.listPosts(accessToken, tenantId),
        hubApi.listRoles(accessToken, tenantId),
        hubApi.listUsers(accessToken, tenantId),
      ]);

      if (orgRes.status === 'fulfilled') {
        const list = orgRes.value;
        const map = new Map<string, OrgNodeItem>();
        for (const item of list) {
          map.set(item.id, {
            key: item.id,
            code: item.code,
            unitType: item.unit_type,
            name: { zh: item.name, en: item.name },
            children: [],
          });
        }
        const roots: OrgNodeItem[] = [];
        for (const item of list) {
          const node = map.get(item.id);
          if (!node) continue;
          if (item.parent_id && map.has(item.parent_id)) {
            map.get(item.parent_id)?.children?.push(node);
          } else {
            roots.push(node);
          }
        }
        setOrgTreeData(roots);
        setOrgFilter((prev) => (prev && map.has(prev) ? prev : (roots[0]?.key ?? '')));
      }

      if (postRes.status === 'fulfilled') {
        setPostChoices(
          (postRes.value.list ?? []).map((p) => ({
            id: p.id,
            code: p.code,
            name: { zh: p.name, en: p.name },
            defaultRoles: { zh: '', en: '' },
            sort: p.sort_order,
            status: 'active',
            remark: { zh: '', en: '' },
            updatedAt: '',
          })),
        );
      }

      if (roleRes.status === 'fulfilled') {
        setRoleChoices(roleRes.value.map((r) => ({ id: r.id, name: r.name })));
      }

      if (userRes.status === 'fulfilled') {
        setUsers(
          (userRes.value.list ?? []).map((u) => ({
            id: u.id,
            name: { zh: u.name, en: u.name },
            phone: u.phone,
            orgKey: u.primary_org_id ?? '',
            orgName: { zh: u.org_name, en: u.org_name },
            postCode: '',
            postName: { zh: '--', en: '--' },
            roles: u.roles.map((rn) => ({ zh: rn, en: rn })),
            status: u.status,
            isBuiltin: u.phone === '13800000000',
            lastLoginAt: u.created_at,
          })),
        );
      } else {
        setLoadError(userRes.reason instanceof Error ? userRes.reason.message : t('err.network'));
      }
    } finally {
      setLoading(false);
    }
  }, [accessToken, t, tenantId]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const allOrgs = useMemo(() => flattenOrgRows(orgTreeData), [orgTreeData]);
  const subtreeKeys = useMemo(() => collectSubtreeKeys(orgTreeData, orgFilter), [orgFilter, orgTreeData]);

  const orgScopedUsers = useMemo(
    () => (!orgFilter || orgFilter === orgTreeData[0]?.key ? users : users.filter((u) => !u.orgKey || subtreeKeys.has(u.orgKey))),
    [orgFilter, orgTreeData, subtreeKeys, users],
  );

  return (
    <Row gutter={[16, 16]}>
      <Col xs={24} lg={6}>
        <Card size="small" title={t('admin.system.orgTreeTitle')}>
          {loading && orgTreeData.length === 0 ? (
            <Skeleton active paragraph={{ rows: 5 }} />
          ) : (
            <Tree
              blockNode
              defaultExpandAll
              className="pm-org-tree"
              selectedKeys={orgFilter ? [orgFilter] : []}
              onSelect={(keys) => {
                if (keys[0]) setOrgFilter(String(keys[0]));
              }}
              treeData={toTreeData(orgTreeData, locale)}
            />
          )}
        </Card>
      </Col>

      <Col xs={24} lg={18}>
        <EnterpriseTable<UserRow>
          rowKey="id"
          data={orgScopedUsers}
          loading={loading}
          error={loadError}
          onRefresh={loadUsers}
          exportFileName="enterprise_users"
          getCheckboxProps={(r) => ({ disabled: Boolean(r.isBuiltin) })}
          filterFields={[
            { name: 'name', label: t('admin.system.userName'), width: 145 },
            {
              name: 'post',
              label: t('admin.system.postName'),
              type: 'select',
              width: 165,
              options: postChoices.map((p) => ({ value: p.code, label: L(locale, p.name) })),
            },
            {
              name: 'status',
              label: t('common.status'),
              type: 'select',
              width: 125,
              options: [
                { value: 'active', label: t('common.enabled') },
                { value: 'disabled', label: t('common.disabled') },
              ],
            },
            { name: 'phone', label: t('admin.system.phone'), width: 150 },
          ]}
          matchFilter={(row, filters) => {
            const nm = (filters.name ?? '').toLowerCase();
            const ph = (filters.phone ?? '').toLowerCase();
            if (nm && !L(locale, row.name).toLowerCase().includes(nm)) return false;
            if (filters.post && row.postCode !== filters.post) return false;
            if (ph && !row.phone.toLowerCase().includes(ph)) return false;
            if (filters.status && row.status !== filters.status) return false;
            return true;
          }}
          primaryAction={{
            label: t('admin.system.addUser'),
            icon: <PlusOutlined />,
            onClick: () => {
              setEditingRow(null);
              setFormOpen(true);
            },
          }}
          batchActions={[
            {
              key: 'enable',
              label: t('common.batchEnable'),
              icon: <CheckCircleOutlined />,
              onClick: (keys, _, clear) => {
                if (!accessToken) return;
                void Promise.all(
                  keys.map((id) => hubApi.updateUser(accessToken, id, { status: 'active' }, tenantId)),
                )
                  .then(async () => {
                    clear();
                    await loadUsers();
                    void message.success(t('common.actionSuccess'));
                  })
                  .catch((err: unknown) =>
                    message.error(err instanceof Error ? err.message : t('common.actionFailed')),
                  );
              },
            },
            {
              key: 'disable',
              label: t('common.batchDisable'),
              icon: <StopOutlined />,
              onClick: (keys, _, clear) => {
                if (!accessToken) return;
                void Promise.all(
                  keys.map((id) => hubApi.updateUser(accessToken, id, { status: 'disabled' }, tenantId)),
                )
                  .then(async () => {
                    clear();
                    await loadUsers();
                    void message.success(t('common.actionSuccess'));
                  })
                  .catch((err: unknown) =>
                    message.error(err instanceof Error ? err.message : t('common.actionFailed')),
                  );
              },
            },
          ]}
          onBatchDelete={(keys) => {
            if (!accessToken) return;
            void Promise.all(keys.map((id) => hubApi.deleteUser(accessToken, id, tenantId)))
              .then(async () => {
                await loadUsers();
                void message.success(t('common.actionSuccess'));
              })
              .catch((err: unknown) =>
                message.error(err instanceof Error ? err.message : t('common.actionFailed')),
              );
          }}
          columns={[
            {
              title: t('admin.system.userName'),
              key: 'name',
              width: 150,
              render: (_, r) => (
                <Space size={6}>
                  <Typography.Text strong>{L(locale, r.name)}</Typography.Text>
                  {r.isBuiltin && <Tag color="warning">{t('common.builtin')}</Tag>}
                </Space>
              ),
            },
            {
              title: t('admin.system.phone'),
              dataIndex: 'phone',
              width: 135,
              render: (v: string) => <span className="tabular-nums">{v}</span>,
            },
            {
              title: t('admin.system.orgName'),
              key: 'org',
              width: 160,
              render: (_, r) => L(locale, r.orgName),
            },
            {
              title: t('admin.system.postName'),
              key: 'post',
              width: 145,
              render: (_, r) => <Tag>{L(locale, r.postName)}</Tag>,
            },
            {
              title: t('admin.system.roles'),
              key: 'roles',
              minWidth: 190,
              render: (_, r) => (
                <Space wrap size={4}>
                  {r.roles.map((rl, idx) => (
                    <Tag key={idx} color="processing">
                      {L(locale, rl)}
                    </Tag>
                  ))}
                </Space>
              ),
            },
            {
              title: t('common.status'),
              key: 'status',
              width: 95,
              render: (_, r) => (
                <Switch
                  size="small"
                  disabled={Boolean(r.isBuiltin)}
                  checked={r.status === 'active'}
                  onChange={(checked) => {
                    if (!accessToken) return;
                    const nextStatus = checked ? 'active' : 'disabled';
                    setUsers((prev) =>
                      prev.map((u) => (u.id === r.id ? { ...u, status: nextStatus } : u)),
                    );
                    void hubApi
                      .updateUser(accessToken, r.id, { status: nextStatus }, tenantId)
                      .then(() => message.success(t('common.savedSuccess')))
                      .catch((err: unknown) => {
                        setUsers((prev) =>
                          prev.map((u) =>
                            u.id === r.id ? { ...u, status: checked ? 'disabled' : 'active' } : u,
                          ),
                        );
                        void message.error(err instanceof Error ? err.message : t('common.actionFailed'));
                      });
                  }}
                />
              ),
            },
            {
              title: t('admin.system.lastLogin'),
              dataIndex: 'lastLoginAt',
              width: 165,
              render: (v?: string) => <span className="tabular-nums">{v ?? '--'}</span>,
            },
            {
              title: t('common.actions'),
              key: 'actions',
              fixed: 'right',
              width: 210,
              render: (_, r) => (
                <Space size={4}>
                  <Button
                    size="small"
                    type="link"
                    onClick={() => {
                      setEditingRow(r);
                      setFormOpen(true);
                    }}
                  >
                    {t('common.edit')}
                  </Button>
                  <Button
                    size="small"
                    type="link"
                    icon={<KeyOutlined />}
                    onClick={() => setResetTarget(r)}
                  >
                    {t('admin.system.resetPwd')}
                  </Button>
                  <Dropdown
                    trigger={['click']}
                    menu={{
                      items: [
                        {
                          key: 'delete',
                          danger: true,
                          disabled: Boolean(r.isBuiltin),
                          icon: <DeleteOutlined />,
                          label: t('common.delete'),
                          onClick: () => setDeleteTarget(r),
                        },
                      ],
                    }}
                  >
                    <Button size="small" type="link">
                      {t('common.more')} <DownOutlined style={{ fontSize: 10 }} />
                    </Button>
                  </Dropdown>
                </Space>
              ),
            },
          ]}
        />
      </Col>

      <EnterpriseFormDrawer<UserFormValues>
        open={formOpen}
        title={editingRow ? t('admin.system.editUser') : t('admin.system.addUser')}
        initialValues={
          editingRow
            ? {
                name: L(locale, editingRow.name),
                phone: editingRow.phone,
                orgKey: editingRow.orgKey,
                postCode: editingRow.postCode,
                roleName: editingRow.roles[0] ? L(locale, editingRow.roles[0]) : (roleChoices[0]?.name ?? ''),
                status: editingRow.status,
              }
            : {
                orgKey: orgFilter || allOrgs[0]?.key || '',
                postCode: postChoices[0]?.code ?? '',
                roleName: roleChoices[0]?.name ?? '',
                status: 'active',
              }
        }
        onClose={() => setFormOpen(false)}
        onSubmit={async (vals) => {
          if (!accessToken) return false;
          const matchedRole = roleChoices.find((r) => r.name === vals.roleName);
          try {
            if (editingRow) {
              await hubApi.updateUser(
                accessToken,
                editingRow.id,
                {
                  phone: vals.phone.trim(),
                  name: vals.name.trim(),
                  primary_org_id: vals.orgKey || '',
                  status: vals.status,
                  role_ids: matchedRole ? [matchedRole.id] : undefined,
                },
                tenantId,
              );
            } else {
              const res = await hubApi.createUser(
                accessToken,
                {
                  phone: vals.phone.trim(),
                  name: vals.name.trim(),
                  primary_org_id: vals.orgKey || '',
                  role_ids: matchedRole ? [matchedRole.id] : [],
                },
                tenantId,
              );
              if (vals.status === 'disabled') {
                await hubApi.updateUser(accessToken, res.id, { status: 'disabled' }, tenantId);
              }
            }
            await loadUsers();
            void message.success(t('common.savedSuccess'));
            return true;
          } catch (err) {
            void message.error(err instanceof Error ? err.message : t('common.actionFailed'));
            return false;
          }
        }}
      >
        {(form) => (
          <>
            <Form.Item name="name" label={t('admin.system.userName')} rules={[{ required: true }]}>
              <Input />
            </Form.Item>
            <Form.Item name="phone" label={t('admin.system.phone')} rules={[{ required: true }]}>
              <Input spellCheck={false} />
            </Form.Item>
            <Form.Item name="orgKey" label={t('admin.system.orgName')}>
              <Select
                options={allOrgs.map((o) => ({
                  value: o.key,
                  label: `${L(locale, o.name)} (${o.code})`,
                }))}
              />
            </Form.Item>
            <Form.Item name="postCode" label={t('admin.system.postName')}>
              <Select
                allowClear
                onChange={(code: string) => {
                  const matched = postChoices.find((p) => p.code === code);
                  if (matched && L(locale, matched.defaultRoles)) {
                    form.setFieldValue('roleName', L(locale, matched.defaultRoles));
                  }
                }}
                options={postChoices.map((p) => ({
                  value: p.code,
                  label: `${L(locale, p.name)} (${p.code})`,
                }))}
              />
            </Form.Item>
            <Form.Item name="roleName" label={t('admin.system.roles')}>
              <Select
                options={roleChoices.map((r) => ({
                  value: r.name,
                  label: r.name,
                }))}
              />
            </Form.Item>
            <Form.Item name="status" label={t('common.status')}>
              <Radio.Group
                options={[
                  { value: 'active', label: t('common.enabled') },
                  { value: 'disabled', label: t('common.disabled') },
                ]}
              />
            </Form.Item>
          </>
        )}
      </EnterpriseFormDrawer>

      <ConfirmModal
        open={Boolean(resetTarget)}
        danger={false}
        title={t('admin.system.resetPwd')}
        description={
          resetTarget
            ? `${L(locale, resetTarget.name)} (${resetTarget.phone})`
            : ''
        }
        confirmText={t('admin.system.resetPwd')}
        onCancel={() => setResetTarget(null)}
        onConfirm={() => {
          if (!resetTarget || !accessToken) return;
          const targetId = resetTarget.id;
          setResetTarget(null);
          void hubApi
            .resetUserPassword(accessToken, targetId, undefined, tenantId)
            .then(() => message.success(t('admin.system.resetPwdSuccess')))
            .catch((err: unknown) =>
              message.error(err instanceof Error ? err.message : t('common.actionFailed')),
            );
        }}
      />

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={t('common.deleteConfirmTitle')}
        description={t('common.deleteConfirmDesc')}
        confirmText={t('common.delete')}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (!deleteTarget || !accessToken) return;
          const targetId = deleteTarget.id;
          setDeleteTarget(null);
          void hubApi
            .deleteUser(accessToken, targetId, tenantId)
            .then(async () => {
              await loadUsers();
              void message.success(t('common.actionSuccess'));
            })
            .catch((err: unknown) =>
              message.error(err instanceof Error ? err.message : t('common.actionFailed')),
            );
        }}
      />
    </Row>
  );
}

/* ==========================================================================
   4. Role Management (/admin/system/roles)
      Chinese Hierarchical Permission Tree + Connector R/W Scope (Zero Model Auth)
   ========================================================================== */

interface PermTreeNodeDef {
  key: string;
  label: BiText;
  kind: 'dir' | 'menu' | 'action';
  children?: PermTreeNodeDef[];
}

const PERMISSION_TREE_DEFS: PermTreeNodeDef[] = [
  {
    key: 'dir:workspace',
    label: { zh: '前台对话工作台', en: 'Foreground Workspace' },
    kind: 'dir',
    children: [
      {
        key: 'dir:workspace:projects',
        label: { zh: '分组与智能体对话', en: 'Groups & Agent Chat' },
        kind: 'menu',
        children: [
          {
            key: 'workspace.project.read',
            label: { zh: '查看分组与会话记录', en: 'View Groups & Sessions' },
            kind: 'action',
          },
          {
            key: 'workspace.project.write',
            label: { zh: '新建与编辑项目分组', en: 'Create & Edit Groups' },
            kind: 'action',
          },
          {
            key: 'workspace.chat.invoke',
            label: { zh: '发起对话与审批写操作票据', en: 'Invoke Chat & Approve Tickets' },
            kind: 'action',
          },
        ],
      },
      {
        key: 'workspace.assistant.manage',
        label: { zh: '微信助理通道绑定与免打扰配置', en: 'WeChat Assistant Channels' },
        kind: 'menu',
      },
      {
        key: 'workspace.connector.read',
        label: { zh: '查看连接器与绑定个人老系统凭证', en: 'Connectors & Personal Credentials' },
        kind: 'menu',
      },
      {
        key: 'workspace.scheduler.manage',
        label: { zh: '智能体定时任务管理与试跑', en: 'Scheduled Agent Tasks' },
        kind: 'menu',
      },
      {
        key: 'workspace.dossier.read',
        label: { zh: '企业业务卷宗库查阅与下载', en: 'Enterprise Dossier Library' },
        kind: 'menu',
      },
    ],
  },
  {
    key: 'admin.dashboard',
    label: { zh: '概览看板', en: 'Overview Dashboard' },
    kind: 'menu',
  },
  {
    key: 'dir:agent',
    label: { zh: 'Agent管理', en: 'Agent Management' },
    kind: 'dir',
    children: [
      {
        key: 'tenant.ai.model.list',
        label: { zh: '模型管理', en: 'Providers & Models' },
        kind: 'menu',
      },
      {
        key: 'tenant.device.list',
        label: { zh: '终端管理', en: 'Terminal Devices' },
        kind: 'menu',
      },
      {
        key: 'tenant.connector.list',
        label: { zh: '连接管理', en: 'Business Connectors' },
        kind: 'menu',
      },
      {
        key: 'tenant.event.list',
        label: { zh: '事件规则', en: 'Event Stream Rules' },
        kind: 'action',
      },
    ],
  },
  {
    key: 'dir:billing',
    label: { zh: '计费中心', en: 'Billing & Quotas' },
    kind: 'dir',
    children: [
      {
        key: 'tenant.billing.usage',
        label: { zh: '钱包预算', en: 'Wallet & Quotas' },
        kind: 'menu',
      },
      {
        key: 'tenant.billing.ledger',
        label: { zh: '账单流水', en: 'Ledger & Usage' },
        kind: 'menu',
      },
    ],
  },
  {
    key: 'dir:system',
    label: { zh: '系统管理', en: 'System & Settings' },
    kind: 'dir',
    children: [
      {
        key: 'system.org.list',
        label: { zh: '组织架构', en: 'Organization Tree' },
        kind: 'menu',
      },
      {
        key: 'system.post.list',
        label: { zh: '岗位管理', en: 'Job Posts' },
        kind: 'menu',
      },
      {
        key: 'system.user.list',
        label: { zh: '用户管理', en: 'User Management' },
        kind: 'menu',
      },
      {
        key: 'system.role.list',
        label: { zh: '角色管理', en: 'Role Management' },
        kind: 'menu',
      },
      {
        key: 'system.config.list',
        label: { zh: '参数配置', en: 'System Configs' },
        kind: 'menu',
      },
      {
        key: 'system.dict.list',
        label: { zh: '字典管理', en: 'Data Dictionaries' },
        kind: 'menu',
      },
      {
        key: 'system.log.list',
        label: { zh: '审计中心', en: 'Audit Center' },
        kind: 'menu',
      },
    ],
  },
];

function collectAllPermLeafKeys(nodes: PermTreeNodeDef[]): string[] {
  const keys: string[] = [];
  for (const n of nodes) {
    if (n.children && n.children.length > 0) {
      keys.push(...collectAllPermLeafKeys(n.children));
    } else {
      keys.push(n.key);
    }
  }
  return keys;
}

function collectAllPermExpandKeys(nodes: PermTreeNodeDef[]): string[] {
  const keys: string[] = [];
  for (const n of nodes) {
    if (n.children && n.children.length > 0) {
      keys.push(n.key, ...collectAllPermExpandKeys(n.children));
    }
  }
  return keys;
}

const ALL_PERM_LEAF_KEYS = collectAllPermLeafKeys(PERMISSION_TREE_DEFS);
const ALL_PERM_LEAF_SET = new Set(ALL_PERM_LEAF_KEYS);
const ALL_PERM_EXPAND_KEYS = collectAllPermExpandKeys(PERMISSION_TREE_DEFS);

interface RoleFormValues {
  name: string;
  code: string;
  levelRank: number;
  dataScope: string;
  status: 'active' | 'disabled';
  remark: string;
}

export function SysRolesPage() {
  const { t } = useTranslation();
  const { message } = AntdApp.useApp();
  const locale = useAuthStore((s) => s.locale);
  const accessToken = useAuthStore((s) => s.accessToken);
  const tenantId = useAuthStore((s) => s.tenantId);

  const [roles, setRoles] = useState<RoleItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editingRole, setEditingRole] = useState<RoleItem | null>(null);
  const [permRole, setPermRole] = useState<RoleItem | null>(null);
  const [savingPerms, setSavingPerms] = useState(false);
  const [permExpandedKeys, setPermExpandedKeys] = useState<string[]>(ALL_PERM_EXPAND_KEYS);
  const [deleteTarget, setDeleteTarget] = useState<RoleItem | null>(null);

  const scopeLabelMap: Record<string, string> = useMemo(
    () => ({
      all: t('admin.system.scopeAll'),
      org_and_sub: t('admin.system.scopeOrgAndSub'),
      org_only: t('admin.system.scopeOrgOnly'),
      self: t('admin.system.scopeSelf'),
      本企业全量数据: t('admin.system.scopeAll'),
      本部门及下级部门: t('admin.system.scopeOrgAndSub'),
      仅本部门数据: t('admin.system.scopeOrgOnly'),
      仅本人数据: t('admin.system.scopeSelf'),
    }),
    [t],
  );

  const loadRoles = useCallback(async () => {
    if (!accessToken) {
      setRoles([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const list = await hubApi.listRoles(accessToken, tenantId);
      setRoles(
        list.map((r) => ({
          id: r.id,
          code: r.code,
          name: { zh: r.name, en: r.name },
          levelRank: r.level_rank,
          dataScope: r.data_scope,
          isBuiltin: r.is_builtin,
          userCount: r.user_count,
          status: 'active',
          remark: { zh: '', en: '' },
          updatedAt: '--',
          checkedPerms: r.permissions.length > 0 ? r.permissions : WORKSPACE_PERMS,
        })),
      );
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : t('err.network'));
    } finally {
      setLoading(false);
    }
  }, [accessToken, t, tenantId]);

  useEffect(() => {
    void loadRoles();
  }, [loadRoles]);

  const livePermRole = useMemo(
    () => (permRole ? roles.find((r) => r.id === permRole.id) ?? null : null),
    [permRole, roles],
  );

  const permTreeData = useMemo((): DataNode[] => {
    const build = (nodes: PermTreeNodeDef[]): DataNode[] =>
      nodes.map((n) => ({
        key: n.key,
        title: (
          <Space size={8}>
            <span>{L(locale, n.label)}</span>
            <Tag
              color={n.kind === 'dir' ? 'gold' : n.kind === 'menu' ? 'processing' : 'default'}
              style={{ fontSize: 11, lineHeight: '18px', paddingInline: 6, marginInlineEnd: 0 }}
            >
              {n.kind === 'dir'
                ? t('admin.system.nodeDir')
                : n.kind === 'menu'
                  ? t('admin.system.nodeMenu')
                  : t('admin.system.nodeAction')}
            </Tag>
          </Space>
        ),
        children: n.children ? build(n.children) : undefined,
      }));
    return build(PERMISSION_TREE_DEFS);
  }, [locale, t]);

  const checkedLeafKeys = useMemo(
    () => (livePermRole ? livePermRole.checkedPerms.filter((k) => ALL_PERM_LEAF_SET.has(k)) : []),
    [livePermRole],
  );
  const allPermsChecked =
    ALL_PERM_LEAF_KEYS.length > 0 && checkedLeafKeys.length === ALL_PERM_LEAF_KEYS.length;
  const halfPermsChecked = !allPermsChecked && checkedLeafKeys.length > 0;

  return (
    <Flex vertical gap={14}>
      <Alert
        type="warning"
        showIcon
        icon={<SafetyCertificateOutlined />}
        title={t('admin.system.antiEscalationBanner')}
      />

      <EnterpriseTable<RoleItem>
        rowKey="id"
        data={roles}
        loading={loading}
        error={loadError}
        onRefresh={loadRoles}
        exportFileName="enterprise_roles"
        getCheckboxProps={(r) => ({ disabled: Boolean(r.isBuiltin) })}
        filterFields={[
          { name: 'keyword', label: t('admin.system.roleListTitle'), width: 190 },
          {
            name: 'status',
            label: t('common.status'),
            type: 'select',
            options: [
              { value: 'active', label: t('common.enabled') },
              { value: 'disabled', label: t('common.disabled') },
            ],
          },
        ]}
        matchFilter={(row, filters) => {
          const kw = (filters.keyword ?? '').toLowerCase();
          if (kw && !L(locale, row.name).toLowerCase().includes(kw) && !row.code.toLowerCase().includes(kw)) {
            return false;
          }
          if (filters.status && row.status !== filters.status) return false;
          return true;
        }}
        primaryAction={{
          label: t('admin.system.addRole'),
          icon: <PlusOutlined />,
          onClick: () => {
            setEditingRole(null);
            setFormOpen(true);
          },
        }}
        onBatchDelete={(keys) => {
          if (!accessToken) return;
          void Promise.all(keys.map((id) => hubApi.deleteRole(accessToken, id, tenantId)))
            .then(async () => {
              await loadRoles();
              void message.success(t('common.actionSuccess'));
            })
            .catch((err: unknown) =>
              message.error(err instanceof Error ? err.message : t('common.actionFailed')),
            );
        }}
        columns={[
          {
            title: t('admin.system.roleListTitle'),
            key: 'name',
            minWidth: 185,
            render: (_, r) => (
              <Space size={6}>
                <Typography.Text strong>{L(locale, r.name)}</Typography.Text>
                {r.isBuiltin && <Tag color="warning">{t('common.builtin')}</Tag>}
              </Space>
            ),
          },
          {
            title: t('common.code'),
            dataIndex: 'code',
            width: 165,
            render: (v: string) => <Typography.Text code>{v}</Typography.Text>,
          },
          {
            title: t('admin.system.roleRank'),
            dataIndex: 'levelRank',
            width: 95,
            align: 'right',
            render: (v: number) => <span className="tabular-nums">{v}</span>,
          },
          {
            title: t('admin.system.dataScope'),
            dataIndex: 'dataScope',
            width: 185,
            render: (v: string) => <Tag color="processing">{scopeLabelMap[v] ?? v}</Tag>,
          },
          {
            title: t('admin.system.userCount'),
            dataIndex: 'userCount',
            width: 100,
            align: 'right',
            render: (v: number) => <span className="tabular-nums">{v}</span>,
          },
          {
            title: t('common.status'),
            key: 'status',
            width: 95,
            render: (_, r) => (
              <Switch
                size="small"
                disabled={Boolean(r.isBuiltin)}
                checked={r.status === 'active'}
                onChange={(checked) =>
                  setRoles((prev) =>
                    prev.map((it) =>
                      it.id === r.id ? { ...it, status: checked ? 'active' : 'disabled' } : it,
                    ),
                  )
                }
              />
            ),
          },
          {
            title: t('common.remark'),
            key: 'remark',
            minWidth: 210,
            ellipsis: { showTitle: false },
            render: (_, r) => {
              const txt = L(locale, r.remark);
              return txt ? <Tooltip title={txt}>{txt}</Tooltip> : '--';
            },
          },
          {
            title: t('common.actions'),
            key: 'actions',
            fixed: 'right',
            width: 225,
            render: (_, r) => (
              <Space size={4}>
                <Button
                  size="small"
                  type="link"
                  icon={<SettingOutlined />}
                  onClick={() => setPermRole(r)}
                >
                  {t('admin.system.configPerm')}
                </Button>
                <Button
                  size="small"
                  type="link"
                  icon={<EditOutlined />}
                  onClick={() => {
                    setEditingRole(r);
                    setFormOpen(true);
                  }}
                >
                  {t('common.edit')}
                </Button>
                <Tooltip title={r.isBuiltin ? t('admin.system.builtinRoleTip') : undefined}>
                  <Button
                    size="small"
                    danger
                    type="link"
                    disabled={Boolean(r.isBuiltin)}
                    onClick={() => setDeleteTarget(r)}
                  >
                    {t('common.delete')}
                  </Button>
                </Tooltip>
              </Space>
            ),
          },
        ]}
      />

      {/* Role Create / Edit Form Drawer */}
      <EnterpriseFormDrawer<RoleFormValues>
        open={formOpen}
        title={editingRole ? t('admin.system.editRole') : t('admin.system.addRole')}
        initialValues={
          editingRole
            ? {
                name: L(locale, editingRole.name),
                code: editingRole.code,
                levelRank: editingRole.levelRank,
                dataScope: editingRole.dataScope,
                status: editingRole.status,
                remark: L(locale, editingRole.remark),
              }
            : {
                levelRank: 30,
                dataScope: 'org_and_sub',
                status: 'active',
              }
        }
        onClose={() => setFormOpen(false)}
        onSubmit={async (vals) => {
          if (!accessToken) return false;
          try {
            if (editingRole) {
              await hubApi.updateRole(
                accessToken,
                editingRole.id,
                {
                  name: vals.name.trim(),
                  data_scope: vals.dataScope,
                  level_rank: vals.levelRank,
                },
                tenantId,
              );
            } else {
              await hubApi.createRole(
                accessToken,
                {
                  code: vals.code.trim(),
                  name: vals.name.trim(),
                  data_scope: vals.dataScope,
                  level_rank: vals.levelRank,
                },
                tenantId,
              );
            }
            await loadRoles();
            void message.success(t('common.savedSuccess'));
            return true;
          } catch (err) {
            void message.error(err instanceof Error ? err.message : t('common.actionFailed'));
            return false;
          }
        }}
      >
        <Form.Item name="name" label={t('common.name')} rules={[{ required: true }]}>
          <Input />
        </Form.Item>
        <Form.Item name="code" label={t('common.code')} rules={[{ required: true }]}>
          <Input spellCheck={false} disabled={Boolean(editingRole)} placeholder="quality_inspector" />
        </Form.Item>
        <Form.Item name="levelRank" label={t('admin.system.roleRank')} rules={[{ required: true }]}>
          <InputNumber min={15} max={99} style={{ width: '100%' }} />
        </Form.Item>
        <Form.Item name="dataScope" label={t('admin.system.dataScope')} rules={[{ required: true }]}>
          <Select
            options={[
              { value: 'all', label: t('admin.system.scopeAll') },
              { value: 'org_and_sub', label: t('admin.system.scopeOrgAndSub') },
              { value: 'org_only', label: t('admin.system.scopeOrgOnly') },
              { value: 'self', label: t('admin.system.scopeSelf') },
            ]}
          />
        </Form.Item>
        <Form.Item name="status" label={t('common.status')}>
          <Radio.Group
            options={[
              { value: 'active', label: t('common.enabled') },
              { value: 'disabled', label: t('common.disabled') },
            ]}
          />
        </Form.Item>
        <Form.Item name="remark" label={t('common.remark')}>
          <Input.TextArea rows={2} />
        </Form.Item>
      </EnterpriseFormDrawer>

      {/* Pure RBAC Chinese Permission Tree Modal (Zero AI / Connector Coupling) */}
      <Modal
        open={Boolean(livePermRole)}
        centered
        width={620}
        title={livePermRole ? `${t('admin.system.configPerm')} · ${L(locale, livePermRole.name)}` : ''}
        onCancel={() => setPermRole(null)}
        destroyOnHidden
        mask={{ closable: false }}
        styles={{ body: { maxHeight: '66vh', overflowY: 'auto', paddingTop: 10 } }}
        footer={
          <Flex justify="flex-end" gap={24}>
            <Button style={{ width: 108 }} disabled={savingPerms} onClick={() => setPermRole(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              type="primary"
              loading={savingPerms}
              style={{ minWidth: 108 }}
              onClick={() => {
                if (!livePermRole || !accessToken) return;
                setSavingPerms(true);
                void hubApi
                  .updateRolePermissions(accessToken, livePermRole.id, livePermRole.checkedPerms, tenantId)
                  .then(async () => {
                    setPermRole(null);
                    await loadRoles();
                    void message.success(t('common.savedSuccess'));
                  })
                  .catch((err: unknown) =>
                    message.error(err instanceof Error ? err.message : t('common.actionFailed')),
                  )
                  .finally(() => setSavingPerms(false));
              }}
            >
              {t('common.save')}
            </Button>
          </Flex>
        }
      >
        {livePermRole && (
          <div
            style={{
              border: '1px solid var(--ant-color-border)',
              borderRadius: 8,
              padding: '12px 14px',
            }}
          >
            <Flex
              align="center"
              justify="space-between"
              wrap
              gap={8}
              style={{
                paddingBottom: 10,
                marginBottom: 10,
                borderBottom: '1px solid var(--ant-color-border-secondary)',
              }}
            >
              <Space size={12}>
                <Checkbox
                  checked={allPermsChecked}
                  indeterminate={halfPermsChecked}
                  onChange={(e) => {
                    const nextPerms = e.target.checked ? [...ALL_PERM_LEAF_KEYS] : [];
                    setRoles((prev) =>
                      prev.map((rl) =>
                        rl.id === livePermRole.id ? { ...rl, checkedPerms: nextPerms } : rl,
                      ),
                    );
                  }}
                >
                  {t('common.all')}
                </Checkbox>
                <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
                  {t('admin.system.permTreeHint')}
                </Typography.Text>
              </Space>

              <Button
                size="small"
                type="link"
                style={{ paddingInline: 4 }}
                onClick={() =>
                  setPermExpandedKeys((prev) =>
                    prev.length > 0 ? [] : ALL_PERM_EXPAND_KEYS,
                  )
                }
              >
                {permExpandedKeys.length > 0
                  ? t('admin.system.collapseAll')
                  : t('admin.system.expandAll')}
              </Button>
            </Flex>

            <Tree
              checkable
              blockNode
              className="pm-org-tree"
              expandedKeys={permExpandedKeys}
              onExpand={(keys) => setPermExpandedKeys(keys.map(String))}
              checkedKeys={checkedLeafKeys}
              onCheck={(checked) => {
                const rawKeys = Array.isArray(checked) ? checked : checked.checked;
                const nextLeaves = rawKeys
                  .map(String)
                  .filter((k) => ALL_PERM_LEAF_SET.has(k));
                setRoles((prev) =>
                  prev.map((rl) =>
                    rl.id !== livePermRole.id
                      ? rl
                      : { ...rl, checkedPerms: nextLeaves },
                  ),
                );
              }}
              treeData={permTreeData}
            />
          </div>
        )}
      </Modal>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={t('common.deleteConfirmTitle')}
        description={t('common.deleteConfirmDesc')}
        confirmText={t('common.delete')}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (!deleteTarget || !accessToken) return;
          const roleId = deleteTarget.id;
          setDeleteTarget(null);
          void hubApi
            .deleteRole(accessToken, roleId, tenantId)
            .then(async () => {
              await loadRoles();
              void message.success(t('common.actionSuccess'));
            })
            .catch((err: unknown) =>
              message.error(err instanceof Error ? err.message : t('common.actionFailed')),
            );
        }}
      />
    </Flex>
  );
}

/* ==========================================================================
   5. Audit Log Center (/admin/system/logs)
   ========================================================================== */

interface AuditLogRow {
  id: string;
  traceId: string;
  operator: string;
  module: string;
  action: string;
  requestIp: string;
  statusCode: number;
  createdAt: string;
}

export function SysLogsPage() {
  const { t } = useTranslation();
  const accessToken = useAuthStore((s) => s.accessToken);
  const tenantId = useAuthStore((s) => s.tenantId);
  const { tab, setTab } = useUrlTableState('op');
  const [auditRows, setAuditRows] = useState<AuditLogRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [inspectRow, setInspectRow] = useState<AuditLogRow | null>(null);

  const moduleLabelMap: Record<string, string> = useMemo(
    () => ({
      iam: t('admin.system.modIam'),
      agent: t('admin.system.modAgent'),
      gateway: t('admin.system.modGateway'),
      mcphub: t('admin.system.modMcphub'),
      eventhub: t('admin.system.modEventhub'),
      billing: t('admin.system.modBilling'),
      scheduler: t('admin.system.modScheduler'),
      dossier: t('admin.system.modDossier'),
      audit: t('admin.system.modAudit'),
      toolbridge: t('admin.system.modDesktop'),
    }),
    [t],
  );

  const loadAuditLogs = useCallback(async () => {
    if (!accessToken) {
      setAuditRows([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      if (tab === 'tool') {
        const res = await hubApi.listToolAudits(accessToken, tenantId);
        setAuditRows(
          (res.list ?? []).map((r) => ({
            id: r.id.slice(0, 12),
            traceId: `trc_${r.id.replace(/-/g, '').slice(0, 12)}`,
            operator: r.operator,
            module: r.target_kind === 'desktop' ? 'toolbridge' : 'mcphub',
            action: `${r.is_write ? '[W] ' : '[R] '}${r.target_name} · ${r.tool_name}${r.result_summary ? ` (${r.result_summary})` : ''}`,
            requestIp: `${r.duration_ms}ms`,
            statusCode: r.ok ? 200 : 500,
            createdAt: r.created_at,
          })),
        );
      } else if (tab === 'ticket') {
        const res = await hubApi.listConfirmTickets(accessToken, tenantId);
        setAuditRows(
          (res.list ?? []).map((r) => ({
            id: r.id.slice(0, 12),
            traceId: `tkt_${r.id.replace(/-/g, '').slice(0, 12)}`,
            operator: r.operator,
            module: r.target_kind === 'desktop' ? 'toolbridge' : 'agent',
            action: `[${r.risk_level.toUpperCase()}] ${r.tool_name} · ${r.summary} (${r.status})`,
            requestIp: r.target_name || '--',
            statusCode: r.status === 'rejected' ? 403 : r.status === 'expired' ? 408 : 200,
            createdAt: r.created_at,
          })),
        );
      } else {
        const res = await hubApi.listAuditOperations(accessToken, tenantId);
        setAuditRows(
          (res.list ?? []).map((r) => ({
            id: r.id.slice(0, 12),
            traceId: `trc_${r.id.replace(/-/g, '').slice(0, 12)}`,
            operator: r.operator,
            module: r.module,
            action: r.action,
            requestIp: r.request_ip || '--',
            statusCode: r.status_code,
            createdAt: r.created_at,
          })),
        );
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : t('err.network'));
    } finally {
      setLoading(false);
    }
  }, [accessToken, t, tab, tenantId]);

  useEffect(() => {
    void loadAuditLogs();
  }, [loadAuditLogs]);

  return (
    <>
      <div className="pm-filter-card" style={{ paddingBlock: '6px 0', marginBottom: 14 }}>
        <Tabs
          activeKey={tab}
          tabBarStyle={{ marginBottom: 0, borderBottom: 'none' }}
          onChange={setTab}
          items={[
            { key: 'op', label: t('admin.system.logOpTab') },
            { key: 'tool', label: t('admin.system.logToolTab') },
            { key: 'ticket', label: t('admin.system.logTicketTab') },
          ]}
        />
      </div>

      <EnterpriseTable<AuditLogRow>
        rowKey="id"
        data={auditRows}
        loading={loading}
        error={loadError}
        onRefresh={loadAuditLogs}
        virtual
        scrollX={1080}
        scrollY={420}
        exportFileName={`audit_logs_${tab}`}
        filterFields={[
          { name: 'operator', label: t('admin.system.auditOperator'), width: 165 },
          {
            name: 'module',
            label: t('admin.system.auditModule'),
            type: 'select',
            width: 185,
            options: Object.entries(moduleLabelMap).map(([value, label]) => ({ value, label })),
          },
          { name: 'action', label: t('admin.system.auditAction'), width: 195 },
        ]}
        matchFilter={(row, filters) => {
          const op = (filters.operator ?? '').toLowerCase();
          const act = (filters.action ?? '').toLowerCase();
          if (op && !row.operator.toLowerCase().includes(op)) return false;
          if (filters.module && row.module !== filters.module) return false;
          if (act && !row.action.toLowerCase().includes(act)) return false;
          return true;
        }}
        columns={[
          {
            title: t('admin.system.auditId'),
            dataIndex: 'id',
            width: 120,
            render: (v: string) => <Typography.Text code>{v}</Typography.Text>,
          },
          { title: t('admin.system.auditOperator'), dataIndex: 'operator', width: 150 },
          {
            title: t('admin.system.auditModule'),
            dataIndex: 'module',
            width: 165,
            render: (v: string) => <Tag>{moduleLabelMap[v] ?? v}</Tag>,
          },
          {
            title: t('admin.system.auditAction'),
            dataIndex: 'action',
            minWidth: 230,
            ellipsis: { showTitle: false },
            render: (v: string) => <Tooltip title={v}>{v}</Tooltip>,
          },
          {
            title: t('admin.system.auditIp'),
            dataIndex: 'requestIp',
            width: 145,
            render: (v: string) =>
              v === '--' ? '--' : <Typography.Text code className="tabular-nums">{v}</Typography.Text>,
          },
          {
            title: t('admin.system.auditStatus'),
            dataIndex: 'statusCode',
            width: 105,
            align: 'right',
            render: (v: number) => (
              <Tag
                color={v >= 500 ? 'error' : v >= 400 ? 'warning' : 'success'}
                className="tabular-nums"
                style={{ marginInlineEnd: 0 }}
              >
                {v}
              </Tag>
            ),
          },
          { title: t('common.createdAt'), dataIndex: 'createdAt', width: 165 },
          {
            title: t('common.actions'),
            key: 'actions',
            fixed: 'right',
            width: 90,
            render: (_, r) => (
              <Button size="small" type="link" icon={<EyeOutlined />} onClick={() => setInspectRow(r)}>
                {t('common.detail')}
              </Button>
            ),
          },
        ]}
      />

      <Drawer
        open={Boolean(inspectRow)}
        title={t('admin.system.auditDetailTitle')}
        onClose={() => setInspectRow(null)}
        resizable={{ onResize: () => {} }}
        styles={{ wrapper: { width: 520 } }}
      >
        {inspectRow && (
          <Descriptions bordered column={1} size="small">
            <Descriptions.Item label={t('admin.system.auditId')}>{inspectRow.id}</Descriptions.Item>
            <Descriptions.Item label="X-Trace-Id">
              <Typography.Text code copyable>{inspectRow.traceId}</Typography.Text>
            </Descriptions.Item>
            <Descriptions.Item label={t('admin.system.auditOperator')}>{inspectRow.operator}</Descriptions.Item>
            <Descriptions.Item label={t('admin.system.auditModule')}>
              <Tag color="processing">{moduleLabelMap[inspectRow.module] ?? inspectRow.module}</Tag>
            </Descriptions.Item>
            <Descriptions.Item label={t('admin.system.auditAction')}>{inspectRow.action}</Descriptions.Item>
            <Descriptions.Item label={t('admin.system.auditIp')}>
              <Typography.Text code className="tabular-nums">{inspectRow.requestIp}</Typography.Text>
            </Descriptions.Item>
            <Descriptions.Item label={t('admin.system.auditStatus')}>
              <Tag
                color={
                  inspectRow.statusCode >= 500
                    ? 'error'
                    : inspectRow.statusCode >= 400
                      ? 'warning'
                      : 'success'
                }
                className="tabular-nums"
              >
                {inspectRow.statusCode}
              </Tag>
            </Descriptions.Item>
            <Descriptions.Item label={t('common.createdAt')}>{inspectRow.createdAt}</Descriptions.Item>
          </Descriptions>
        )}
      </Drawer>
    </>
  );
}
