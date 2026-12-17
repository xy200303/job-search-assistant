import {
  ColumnHeightOutlined,
  DeleteOutlined,
  DownOutlined,
  DownloadOutlined,
  PlusOutlined,
  ReloadOutlined,
  SearchOutlined,
  SettingOutlined,
  UpOutlined,
} from '@ant-design/icons';
import {
  App as AntdApp,
  Button,
  Checkbox,
  Dropdown,
  Empty,
  Flex,
  Input,
  Pagination,
  Popover,
  Result,
  Select,
  Skeleton,
  Space,
  Table,
  Tooltip,
  Typography,
} from 'antd';
import type { ColumnsType, TableProps } from 'antd/es/table';
import { type Key, type ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { ConfirmModal } from '@/components/common/ConfirmModal';

export interface EnterpriseFilterField {
  name: string;
  label: string;
  type?: 'input' | 'select';
  placeholder?: string;
  options?: Array<{ value: string; label: string }>;
  width?: number;
}

export interface EnterpriseBatchAction<T> {
  key: string;
  label: string;
  icon?: ReactNode;
  danger?: boolean;
  onClick: (selectedKeys: string[], selectedRows: T[], clearSelection: () => void) => void;
}

export interface EnterpriseTableProps<T extends object> {
  rowKey: keyof T & string;
  data: T[];
  columns: ColumnsType<T>;
  headerTitle?: ReactNode;
  urlPrefix?: string;
  filterFields?: EnterpriseFilterField[];
  matchFilter?: (row: T, filters: Record<string, string>) => boolean;
  enableSelection?: boolean;
  getCheckboxProps?: NonNullable<TableProps<T>['rowSelection']>['getCheckboxProps'];
  primaryAction?: {
    label: string;
    icon?: ReactNode;
    onClick: () => void;
  };
  onBatchDelete?: (selectedKeys: string[], selectedRows: T[]) => void;
  batchDeleteConfirmDesc?: ReactNode;
  batchActions?: EnterpriseBatchAction<T>[];
  extraToolbarLeft?: ReactNode;
  exportFileName?: string;
  exportRow?: (row: T) => Record<string, string | number>;
  expandable?: TableProps<T>['expandable'];
  loading?: boolean;
  error?: string | null;
  onRefresh?: () => Promise<void> | void;
  virtual?: boolean;
  scrollX?: number | string;
  scrollY?: number;
  defaultPageSize?: number;
  footerNote?: ReactNode;
}

type TableDensity = 'large' | 'middle' | 'small';

function triggerCsvDownload(fileName: string, rows: Array<Record<string, string | number>>) {
  if (rows.length === 0) return;
  const headers = Object.keys(rows[0]);
  const escapeCell = (val: string | number) => {
    const str = String(val ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const csvBody = [
    headers.map(escapeCell).join(','),
    ...rows.map((r) => headers.map((h) => escapeCell(r[h] ?? '')).join(',')),
  ].join('\r\n');
  const blob = new Blob([`\uFEFF${csvBody}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${fileName}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Standard commercial enterprise B2B table adhering to AGENTS.md §5.2:
 * - Collapsible multi-condition query bar synced to URL Query
 * - Multi-select checkboxes + batch operation bar + anti-misclick ConfirmModal
 * - Primary CTA, Batch Delete, CSV/Excel export, Column Visibility, Density switch, Refresh
 * - Tabular numerals, fixed right action column, smart search-empty vs data-empty states, URL pagination
 */
export function EnterpriseTable<T extends object>({
  rowKey,
  data,
  columns,
  headerTitle,
  urlPrefix = '',
  filterFields = [],
  matchFilter,
  enableSelection,
  getCheckboxProps,
  primaryAction,
  onBatchDelete,
  batchDeleteConfirmDesc,
  batchActions = [],
  extraToolbarLeft,
  exportFileName,
  exportRow,
  expandable,
  loading = false,
  error = null,
  onRefresh,
  virtual = false,
  scrollX = 'max-content',
  scrollY,
  defaultPageSize = 20,
  footerNote,
}: EnterpriseTableProps<T>) {
  const { t } = useTranslation();
  const { message } = AntdApp.useApp();
  const [searchParams, setSearchParams] = useSearchParams();

  const paramKey = useCallback((k: string) => (urlPrefix ? `${urlPrefix}_${k}` : k), [urlPrefix]);

  // Committed filters read from URL Query
  const committedFilters = useMemo(() => {
    const map: Record<string, string> = {};
    for (const f of filterFields) {
      map[f.name] = searchParams.get(paramKey(f.name)) ?? '';
    }
    return map;
  }, [filterFields, paramKey, searchParams]);

  const [draftFilters, setDraftFilters] = useState<Record<string, string>>(committedFilters);
  useEffect(() => {
    setDraftFilters(committedFilters);
  }, [committedFilters]);

  const rawPage = Number(searchParams.get(paramKey('page')) ?? '1');
  const rawSize = Number(searchParams.get(paramKey('page_size')) ?? String(defaultPageSize));
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1;
  const pageSize = Number.isFinite(rawSize) && rawSize >= 1 ? Math.min(rawSize, 200) : defaultPageSize;

  const [filterExpanded, setFilterExpanded] = useState(false);
  const [density, setDensity] = useState<TableDensity>('middle');
  const [refreshing, setRefreshing] = useState(false);
  const [selectedKeys, setSelectedKeys] = useState<Key[]>([]);
  const [batchDeleteOpen, setBatchDeleteOpen] = useState(false);

  // Column visibility state
  const toggleableColumns = useMemo(
    () =>
      columns
        .map((col, idx) => ({
          colKey: String(col.key ?? ('dataIndex' in col ? col.dataIndex : idx)),
          title: typeof col.title === 'string' ? col.title : `#${idx + 1}`,
          fixedRight: col.fixed === 'right',
        }))
        .filter((c) => !c.fixedRight),
    [columns],
  );

  const [hiddenColKeys, setHiddenColKeys] = useState<string[]>([]);

  const visibleColumns = useMemo(
    () =>
      columns.filter((col, idx) => {
        const colKey = String(col.key ?? ('dataIndex' in col ? col.dataIndex : idx));
        return !hiddenColKeys.includes(colKey);
      }),
    [columns, hiddenColKeys],
  );

  const commitFiltersToUrl = useCallback(
    (nextFilters: Record<string, string>) => {
      const next = new URLSearchParams(searchParams);
      for (const f of filterFields) {
        const val = (nextFilters[f.name] ?? '').trim();
        if (val) {
          next.set(paramKey(f.name), val);
        } else {
          next.delete(paramKey(f.name));
        }
      }
      next.set(paramKey('page'), '1');
      setSearchParams(next);
    },
    [filterFields, paramKey, searchParams, setSearchParams],
  );

  const handleSearch = () => {
    commitFiltersToUrl(draftFilters);
  };

  const handleReset = () => {
    const empty: Record<string, string> = {};
    for (const f of filterFields) empty[f.name] = '';
    setDraftFilters(empty);
    commitFiltersToUrl(empty);
  };

  const handlePageChange = (nextPage: number, nextSize: number) => {
    const next = new URLSearchParams(searchParams);
    next.set(paramKey('page'), String(nextPage));
    next.set(paramKey('page_size'), String(Math.min(nextSize, 200)));
    setSearchParams(next);
  };

  const hasActiveFilter = useMemo(
    () => Object.values(committedFilters).some((v) => v.trim().length > 0),
    [committedFilters],
  );

  const filteredData = useMemo(() => {
    if (!matchFilter || !hasActiveFilter) return data;
    return data.filter((row) => matchFilter(row, committedFilters));
  }, [committedFilters, data, hasActiveFilter, matchFilter]);

  const pagedData = useMemo(() => {
    if (virtual) return filteredData;
    const start = (page - 1) * pageSize;
    return filteredData.slice(start, start + pageSize);
  }, [filteredData, page, pageSize, virtual]);

  // Keep selection strictly bounded to existing rows
  const dataMap = useMemo(() => {
    const map = new Map<string, T>();
    for (const item of filteredData) {
      map.set(String(item[rowKey]), item);
    }
    return map;
  }, [filteredData, rowKey]);

  const selectionEnabled = enableSelection ?? (Boolean(onBatchDelete) || batchActions.length > 0);

  const validSelectedKeys = useMemo(
    () => (selectionEnabled ? selectedKeys.map(String).filter((k) => dataMap.has(k)) : []),
    [dataMap, selectedKeys, selectionEnabled],
  );

  const selectedRows = useMemo(
    () => validSelectedKeys.map((k) => dataMap.get(k)).filter((r): r is T => Boolean(r)),
    [dataMap, validSelectedKeys],
  );

  const clearSelection = useCallback(() => setSelectedKeys([]), []);

  const handleRefresh = () => {
    setRefreshing(true);
    if (onRefresh) {
      void Promise.resolve(onRefresh()).finally(() => setRefreshing(false));
      return;
    }
    window.setTimeout(() => setRefreshing(false), 240);
  };

  const handleExport = () => {
    if (!exportFileName) return;
    const targetRows = selectedRows.length > 0 ? selectedRows : filteredData;
    if (targetRows.length === 0) return;
    const mapped = targetRows.map((row) => {
      if (exportRow) return exportRow(row);
      const plain: Record<string, string | number> = {};
      for (const [k, v] of Object.entries(row as Record<string, unknown>)) {
        if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
          plain[k] = String(v);
        } else if (v && typeof v === 'object' && 'zh' in v) {
          plain[k] = String((v as { zh: string }).zh);
        }
      }
      return plain;
    });
    triggerCsvDownload(exportFileName, mapped);
    void message.success(t('common.actionSuccess'));
  };

  const displayedFilterFields =
    filterFields.length > 3 && !filterExpanded ? filterFields.slice(0, 3) : filterFields;

  return (
    <div>
      {/* 1. Collapsible Multi-Condition Filter Card */}
      {filterFields.length > 0 && (
        <div className="pm-filter-card">
          <Flex wrap gap="10px 16px" align="center">
            {displayedFilterFields.map((field) => (
              <Flex key={field.name} align="center" gap={8}>
                <Typography.Text style={{ fontSize: 13, whiteSpace: 'nowrap' }}>
                  {field.label}
                </Typography.Text>
                {field.type === 'select' ? (
                  <Select
                    allowClear
                    aria-label={field.label}
                    value={draftFilters[field.name] || undefined}
                    placeholder={field.placeholder ?? t('common.all')}
                    style={{ width: field.width ?? 150 }}
                    options={field.options}
                    onChange={(val) => {
                      const nextVal = val ?? '';
                      const next = { ...draftFilters, [field.name]: nextVal };
                      setDraftFilters(next);
                      commitFiltersToUrl(next);
                    }}
                  />
                ) : (
                  <Input
                    allowClear
                    aria-label={field.label}
                    value={draftFilters[field.name] ?? ''}
                    placeholder={field.placeholder ?? field.label}
                    style={{ width: field.width ?? 185 }}
                    onChange={(e) =>
                      setDraftFilters((prev) => ({ ...prev, [field.name]: e.target.value }))
                    }
                    onPressEnter={handleSearch}
                  />
                )}
              </Flex>
            ))}

            <Space size={8}>
              <Button type="primary" icon={<SearchOutlined />} onClick={handleSearch}>
                {t('common.query')}
              </Button>
              <Button icon={<ReloadOutlined />} onClick={handleReset}>
                {t('common.reset')}
              </Button>
              {filterFields.length > 3 && (
                <Button
                  type="link"
                  size="small"
                  icon={filterExpanded ? <UpOutlined /> : <DownOutlined />}
                  onClick={() => setFilterExpanded((v) => !v)}
                >
                  {filterExpanded ? t('common.collapse') : t('common.expand')}
                </Button>
              )}
            </Space>
          </Flex>
        </div>
      )}

      {/* 2. Main Enterprise Table Card */}
      <div className="pm-table-card">
        {/* Toolbar */}
        <Flex align="center" justify="space-between" wrap gap={10} style={{ marginBottom: 12 }}>
          <Space wrap size={8}>
            {headerTitle && (
              <Typography.Text strong style={{ fontSize: 15, marginInlineEnd: 8 }}>
                {headerTitle}
              </Typography.Text>
            )}
            {primaryAction && (
              <Button
                type="primary"
                icon={primaryAction.icon ?? <PlusOutlined />}
                onClick={primaryAction.onClick}
              >
                {primaryAction.label}
              </Button>
            )}
            {onBatchDelete && (
              <Button
                danger
                icon={<DeleteOutlined />}
                disabled={validSelectedKeys.length === 0}
                onClick={() => setBatchDeleteOpen(true)}
              >
                {t('common.batchDelete')}
                {validSelectedKeys.length > 0 ? ` (${validSelectedKeys.length})` : ''}
              </Button>
            )}
            {batchActions.map((act) => (
              <Button
                key={act.key}
                danger={act.danger}
                icon={act.icon}
                disabled={validSelectedKeys.length === 0}
                onClick={() => act.onClick(validSelectedKeys, selectedRows, clearSelection)}
              >
                {act.label}
              </Button>
            ))}
            {extraToolbarLeft}
            {exportFileName && (
              <Button
                icon={<DownloadOutlined />}
                disabled={filteredData.length === 0}
                onClick={handleExport}
              >
                {validSelectedKeys.length > 0 ? t('common.exportSelected') : t('common.export')}
              </Button>
            )}
          </Space>

          <Space size={4}>
            <Tooltip title={t('common.refresh')}>
              <Button
                type="text"
                shape="circle"
                aria-label={t('common.refresh')}
                icon={<ReloadOutlined spin={Boolean(loading) || refreshing} />}
                onClick={handleRefresh}
              />
            </Tooltip>

            <Dropdown
              trigger={['click']}
              placement="bottomRight"
              menu={{
                selectable: true,
                selectedKeys: [density],
                items: [
                  { key: 'large', label: t('common.densityLarge') },
                  { key: 'middle', label: t('common.densityMiddle') },
                  { key: 'small', label: t('common.densitySmall') },
                ],
                onClick: ({ key }) => setDensity(key as TableDensity),
              }}
            >
              <Tooltip title={t('common.density')}>
                <Button type="text" shape="circle" aria-label={t('common.density')} icon={<ColumnHeightOutlined />} />
              </Tooltip>
            </Dropdown>

            <Popover
              trigger="click"
              placement="bottomRight"
              title={
                <Flex align="center" justify="space-between" gap={16}>
                  <span>{t('common.columnSetting')}</span>
                  <Button type="link" size="small" style={{ padding: 0 }} onClick={() => setHiddenColKeys([])}>
                    {t('common.resetColumns')}
                  </Button>
                </Flex>
              }
              content={
                <Flex vertical gap={6} style={{ minWidth: 168 }}>
                  {toggleableColumns.map((col) => {
                    const checked = !hiddenColKeys.includes(col.colKey);
                    return (
                      <Checkbox
                        key={col.colKey}
                        checked={checked}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setHiddenColKeys((prev) => prev.filter((k) => k !== col.colKey));
                          } else if (toggleableColumns.length - hiddenColKeys.length > 1) {
                            setHiddenColKeys((prev) => [...prev, col.colKey]);
                          }
                        }}
                      >
                        {col.title}
                      </Checkbox>
                    );
                  })}
                </Flex>
              }
            >
              <Tooltip title={t('common.columnSetting')}>
                <Button type="text" shape="circle" aria-label={t('common.columnSetting')} icon={<SettingOutlined />} />
              </Tooltip>
            </Popover>
          </Space>
        </Flex>

        {/* Multi-Select Batch Strip */}
        {selectionEnabled && validSelectedKeys.length > 0 && (
          <div className="pm-selection-bar">
            <Space size={12}>
              <Typography.Text strong style={{ color: 'var(--ant-color-primary)', fontSize: 13 }}>
                {t('common.selectedCount', { count: validSelectedKeys.length })}
              </Typography.Text>
              {exportFileName && (
                <Button type="link" size="small" style={{ padding: 0 }} onClick={handleExport}>
                  {t('common.exportSelected')}
                </Button>
              )}
            </Space>
            <Button type="link" size="small" style={{ padding: 0 }} onClick={clearSelection}>
              {t('common.clearSelection')}
            </Button>
          </div>
        )}

        {/* Table Body: Three explicit states per AGENTS.md §5.2.3 (Initial Skeleton / Error Retry / Data or Empty) */}
        {(loading || refreshing) && data.length === 0 ? (
          <div style={{ padding: '12px 4px 16px' }} aria-busy="true">
            <Skeleton
              active
              title={{ width: '38%' }}
              paragraph={{ rows: 6, width: ['100%', '97%', '99%', '95%', '98%', '92%'] }}
            />
          </div>
        ) : error && data.length === 0 ? (
          <Result
            status="warning"
            style={{ padding: '28px 16px' }}
            title={t('common.loadFailed')}
            subTitle={error}
            extra={
              <Button type="primary" icon={<ReloadOutlined />} onClick={handleRefresh}>
                {t('common.retry')}
              </Button>
            }
          />
        ) : (
          <Table<T>
            rowKey={rowKey}
            size={density}
            loading={Boolean(loading) || refreshing}
            virtual={virtual}
            scroll={{
              x: virtual ? (typeof scrollX === 'number' ? scrollX : 1020) : scrollX,
              y: virtual ? (scrollY ?? 420) : scrollY,
            }}
            pagination={false}
            dataSource={pagedData}
            columns={visibleColumns}
            expandable={expandable}
            rowSelection={
              selectionEnabled
                ? {
                    columnWidth: 48,
                    fixed: 'left',
                    selectedRowKeys: validSelectedKeys,
                    onChange: (keys) => setSelectedKeys(keys),
                    getCheckboxProps,
                  }
                : undefined
            }
            locale={{
              emptyText: (
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description={hasActiveFilter ? t('common.emptySearch') : t('common.emptyData')}
                >
                  {hasActiveFilter ? (
                    <Button onClick={handleReset}>{t('common.reset')}</Button>
                  ) : primaryAction ? (
                    <Button
                      type="primary"
                      icon={primaryAction.icon ?? <PlusOutlined />}
                      onClick={primaryAction.onClick}
                    >
                      {primaryAction.label}
                    </Button>
                  ) : null}
                </Empty>
              ),
            }}
          />
        )}

        {/* Pagination & Footer Note */}
        {(!virtual || footerNote) && (
          <Flex
            align="center"
            justify={footerNote ? 'space-between' : 'flex-end'}
            wrap
            gap={12}
            style={{ marginTop: 16 }}
          >
            {footerNote && (
              <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
                {footerNote}
              </Typography.Text>
            )}
            {!virtual && filteredData.length > 0 && (
              <Pagination
                current={page}
                pageSize={pageSize}
                total={filteredData.length}
                showSizeChanger
                pageSizeOptions={[10, 20, 50, 100]}
                showTotal={(total) => t('common.totalRecords', { total })}
                onChange={handlePageChange}
              />
            )}
          </Flex>
        )}
      </div>

      {/* Centered Anti-Misclick Batch Delete Modal */}
      {onBatchDelete && (
        <ConfirmModal
          open={batchDeleteOpen}
          title={t('common.deleteConfirmTitle')}
          description={batchDeleteConfirmDesc ?? t('common.deleteConfirmDesc')}
          confirmText={t('common.delete')}
          onCancel={() => setBatchDeleteOpen(false)}
          onConfirm={() => {
            onBatchDelete(validSelectedKeys, selectedRows);
            clearSelection();
            setBatchDeleteOpen(false);
          }}
        />
      )}
    </div>
  );
}
