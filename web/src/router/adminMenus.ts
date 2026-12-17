import type { AdminManageScope } from '@/stores/useAuthStore';

export type AdminIconKey =
  | 'dashboard'
  | 'api'
  | 'robot'
  | 'cluster'
  | 'thunderbolt'
  | 'desktop'
  | 'dollar'
  | 'wallet'
  | 'account-book'
  | 'setting'
  | 'apartment'
  | 'idcard'
  | 'team'
  | 'safety'
  | 'audit'
  | 'crown'
  | 'bank'
  | 'cloud-server'
  | 'sliders'
  | 'book'
  | 'career';

export type AdminPageKey =
  | 'dashboard'
  | 'agentModels'
  | 'agentDevices'
  | 'agentConnectors'
  | 'billingUsage'
  | 'billingLedger'
  | 'careerOps'
  | 'sysOrgs'
  | 'sysPosts'
  | 'sysUsers'
  | 'sysRoles'
  | 'sysConfigs'
  | 'sysDicts'
  | 'sysLogs'
  | 'platTenants';

export interface AdminRouteNode {
  path: string;
  i18nKey: string;
  icon: AdminIconKey;
  requiredPerm: string;
  pageKey?: AdminPageKey;
  tenantOnly?: boolean;
  children?: readonly AdminRouteNode[];
}

// Code-defined static enterprise console menu tree:
// Deduplicated single menu set with Top Scope Switcher (Platform Global Baseline <-> Tenant Scope).
export const ADMIN_MENU_TREE: readonly AdminRouteNode[] = [
  {
    path: '/admin/dashboard',
    i18nKey: 'admin.menu.dashboard',
    icon: 'dashboard',
    requiredPerm: 'admin.dashboard',
    pageKey: 'dashboard',
  },
  {
    path: '/admin/agent',
    i18nKey: 'admin.menu.agentMgmt',
    icon: 'robot',
    requiredPerm: 'tenant.ai.model.list',
    children: [
      {
        path: '/admin/agent/models',
        i18nKey: 'admin.menu.agentProvidersModels',
        icon: 'cloud-server',
        requiredPerm: 'tenant.ai.model.list',
        pageKey: 'agentModels',
      },
      {
        path: '/admin/agent/devices',
        i18nKey: 'admin.menu.agentDevices',
        icon: 'desktop',
        requiredPerm: 'tenant.device.list',
        pageKey: 'agentDevices',
        tenantOnly: true,
      },
      {
        path: '/admin/agent/connectors',
        i18nKey: 'admin.menu.agentConnectors',
        icon: 'cluster',
        requiredPerm: 'tenant.connector.list',
        pageKey: 'agentConnectors',
      },
    ],
  },
  {
    path: '/admin/billing',
    i18nKey: 'admin.menu.billing',
    icon: 'dollar',
    requiredPerm: 'tenant.billing.usage',
    tenantOnly: true,
    children: [
      {
        path: '/admin/billing/usage',
        i18nKey: 'admin.menu.billingUsage',
        icon: 'wallet',
        requiredPerm: 'tenant.billing.usage',
        pageKey: 'billingUsage',
        tenantOnly: true,
      },
      {
        path: '/admin/billing/ledger',
        i18nKey: 'admin.menu.billingLedger',
        icon: 'account-book',
        requiredPerm: 'tenant.billing.ledger',
        pageKey: 'billingLedger',
        tenantOnly: true,
      },
    ],
  },
  {
    path: '/admin/career',
    i18nKey: 'admin.menu.careerOps',
    icon: 'career',
    requiredPerm: 'career.admin.read',
    pageKey: 'careerOps',
    tenantOnly: true,
  },
  {
    path: '/admin/system',
    i18nKey: 'admin.menu.system',
    icon: 'setting',
    requiredPerm: 'system.config.list',
    children: [
      {
        path: '/admin/system/orgs',
        i18nKey: 'admin.menu.sysOrgs',
        icon: 'apartment',
        requiredPerm: 'system.org.list',
        pageKey: 'sysOrgs',
        tenantOnly: true,
      },
      {
        path: '/admin/system/posts',
        i18nKey: 'admin.menu.sysPosts',
        icon: 'idcard',
        requiredPerm: 'system.post.list',
        pageKey: 'sysPosts',
        tenantOnly: true,
      },
      {
        path: '/admin/system/users',
        i18nKey: 'admin.menu.sysUsers',
        icon: 'team',
        requiredPerm: 'system.user.list',
        pageKey: 'sysUsers',
        tenantOnly: true,
      },
      {
        path: '/admin/system/roles',
        i18nKey: 'admin.menu.sysRoles',
        icon: 'safety',
        requiredPerm: 'system.role.list',
        pageKey: 'sysRoles',
        tenantOnly: true,
      },
      {
        path: '/admin/system/configs',
        i18nKey: 'admin.menu.sysConfigs',
        icon: 'sliders',
        requiredPerm: 'system.config.list',
        pageKey: 'sysConfigs',
      },
      {
        path: '/admin/system/dicts',
        i18nKey: 'admin.menu.sysDicts',
        icon: 'book',
        requiredPerm: 'system.dict.list',
        pageKey: 'sysDicts',
      },
      {
        path: '/admin/system/logs',
        i18nKey: 'admin.menu.sysLogs',
        icon: 'audit',
        requiredPerm: 'system.log.list',
        pageKey: 'sysLogs',
      },
    ],
  },
  {
    path: '/admin/tenants',
    i18nKey: 'admin.menu.platTenants',
    icon: 'bank',
    requiredPerm: 'platform.tenant.list',
    pageKey: 'platTenants',
  },
];

// Pure RBAC permission pruning:
// In standalone mode, backend /auth/me omits `platform.tenant.*` so `/admin/tenants` is pruned naturally.
export function filterAuthorizedMenuTree(
  perms: readonly string[],
  adminScope: AdminManageScope = 'tenant',
  nodes: readonly AdminRouteNode[] = ADMIN_MENU_TREE,
): AdminRouteNode[] {
  const permSet = new Set(perms);

  const canPass = (node: AdminRouteNode): boolean => {
    if (node.tenantOnly && adminScope === 'platform') {
      return false;
    }
    return permSet.has(node.requiredPerm);
  };

  const result: AdminRouteNode[] = [];
  for (const node of nodes) {
    if (node.tenantOnly && adminScope === 'platform') {
      continue;
    }
    if (node.children && node.children.length > 0) {
      const allowedChildren = filterAuthorizedMenuTree(perms, adminScope, node.children);
      if (allowedChildren.length > 0) {
        result.push({ ...node, children: allowedChildren });
      }
    } else if (canPass(node)) {
      result.push({ ...node });
    }
  }
  return result;
}

export function flattenAuthorizedLeafPaths(nodes: readonly AdminRouteNode[]): string[] {
  const paths: string[] = [];
  for (const n of nodes) {
    if (n.children && n.children.length > 0) {
      paths.push(...flattenAuthorizedLeafPaths(n.children));
    } else {
      paths.push(n.path);
    }
  }
  return paths;
}

export function findBreadcrumbChain(nodes: readonly AdminRouteNode[], targetPath: string): AdminRouteNode[] {
  for (const n of nodes) {
    if (n.path === targetPath && (!n.children || n.children.length === 0)) {
      return [n];
    }
    if (n.children && n.children.length > 0) {
      const subChain = findBreadcrumbChain(n.children, targetPath);
      if (subChain.length > 0) {
        return [n, ...subChain];
      }
    }
  }
  return [];
}
