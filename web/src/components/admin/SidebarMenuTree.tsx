import {
  AccountBookOutlined,
  ApartmentOutlined,
  ApiOutlined,
  AuditOutlined,
  BankOutlined,
  BookOutlined,
  CloudServerOutlined,
  ClusterOutlined,
  CrownOutlined,
  DashboardOutlined,
  DesktopOutlined,
  DollarOutlined,
  IdcardOutlined,
  RobotOutlined,
  SafetyCertificateOutlined,
  SettingOutlined,
  SlidersOutlined,
  SolutionOutlined,
  TeamOutlined,
  ThunderboltOutlined,
  WalletOutlined,
} from '@ant-design/icons';
import { Menu } from 'antd';
import type { MenuProps } from 'antd';
import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  type AdminIconKey,
  type AdminRouteNode,
  findBreadcrumbChain,
} from '@/router/adminMenus';

const ADMIN_ICON_REGISTRY: Record<AdminIconKey, ReactNode> = {
  dashboard: <DashboardOutlined />,
  api: <ApiOutlined />,
  robot: <RobotOutlined />,
  cluster: <ClusterOutlined />,
  thunderbolt: <ThunderboltOutlined />,
  desktop: <DesktopOutlined />,
  dollar: <DollarOutlined />,
  wallet: <WalletOutlined />,
  'account-book': <AccountBookOutlined />,
  setting: <SettingOutlined />,
  apartment: <ApartmentOutlined />,
  idcard: <IdcardOutlined />,
  team: <TeamOutlined />,
  safety: <SafetyCertificateOutlined />,
  audit: <AuditOutlined />,
  crown: <CrownOutlined />,
  bank: <BankOutlined />,
  'cloud-server': <CloudServerOutlined />,
  sliders: <SlidersOutlined />,
  book: <BookOutlined />,
  career: <SolutionOutlined />,
};

export function renderAdminMenuIcon(iconKey: AdminIconKey): ReactNode {
  return ADMIN_ICON_REGISTRY[iconKey];
}

function buildMenuTreeItems(
  nodes: readonly AdminRouteNode[],
  translate: (key: string) => string,
): NonNullable<MenuProps['items']> {
  return nodes.map((node) => {
    const icon = renderAdminMenuIcon(node.icon);
    if (node.children && node.children.length > 0) {
      return {
        key: node.path,
        icon,
        label: translate(node.i18nKey),
        children: buildMenuTreeItems(node.children, translate),
      };
    }
    return {
      key: node.path,
      icon,
      label: translate(node.i18nKey),
    };
  });
}

export interface SidebarMenuTreeProps {
  nodes: readonly AdminRouteNode[];
  selectedPath: string;
  collapsed: boolean;
  onNavigate: (path: string) => void;
}

/**
 * Reusable N-level recursive enterprise sidebar menu tree.
 * Dynamically renders parent SubMenus, child/grandchild items, icons, and accordion open state
 * directly from declarative `AdminRouteNode[]` definitions.
 */
export function SidebarMenuTree({
  nodes,
  selectedPath,
  collapsed,
  onNavigate,
}: SidebarMenuTreeProps) {
  const { t } = useTranslation();

  const activeAncestors = useMemo(() => {
    const chain = findBreadcrumbChain(nodes, selectedPath);
    return chain.slice(0, -1).map((n) => n.path);
  }, [nodes, selectedPath]);

  const [openKeys, setOpenKeys] = useState<string[]>(activeAncestors);

  useEffect(() => {
    if (!collapsed && activeAncestors.length > 0) {
      setOpenKeys(activeAncestors);
    }
  }, [activeAncestors, collapsed]);

  const rootGroupKeys = useMemo(
    () => new Set(nodes.filter((n) => n.children && n.children.length > 0).map((n) => n.path)),
    [nodes],
  );

  const items = useMemo(() => buildMenuTreeItems(nodes, t), [nodes, t]);

  return (
    <Menu
      className="pm-sidebar-menu"
      mode="inline"
      theme="dark"
      inlineCollapsed={collapsed}
      selectedKeys={[selectedPath]}
      openKeys={collapsed ? [] : openKeys}
      onOpenChange={(nextKeys) => {
        const latestKey = nextKeys.find((k) => !openKeys.includes(k));
        if (latestKey && rootGroupKeys.has(latestKey)) {
          // Accordion behavior for top-level groups while preserving nested expansion
          setOpenKeys([latestKey]);
        } else {
          setOpenKeys(nextKeys);
        }
      }}
      onClick={({ key }) => onNavigate(String(key))}
      items={items}
    />
  );
}
