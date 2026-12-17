-- +goose Up
-- Keep the existing connector id so role policies and disabled status survive.
UPDATE mcp_servers SET code='builtin-career', name='求职助手工具',
 endpoint_url='builtin://internal/module/career', target_system_url='builtin://career',
 tools_count=4, discovered_tools_json='[]'
WHERE is_builtin AND code='builtin-propcalc';
UPDATE sys_roles SET name='求职者', data_scope='self'
WHERE is_builtin AND code='project_manager' AND name='物业项目经理';

-- +goose Down
UPDATE mcp_servers SET code='builtin-propcalc', name='物业招投标与保本费精算引擎',
 endpoint_url='builtin://internal/module/propcalc', target_system_url='builtin://propcalc',
 tools_count=6, discovered_tools_json='[]'
WHERE is_builtin AND code='builtin-career';
UPDATE sys_roles SET name='物业项目经理', data_scope='org_and_sub'
WHERE is_builtin AND code='project_manager' AND name='求职者';
