package opregistry

import (
	"fmt"
	"sync"
)

// Operation unifies HTTP routes and MCP tool permissions in a single source of truth.
type Operation struct {
	PermCode    string
	Module      string
	Description string
	Scope       string // workspace | tenant_admin | platform_admin
}

type Registry struct {
	mu  sync.RWMutex
	ops map[string]Operation
}

func New() *Registry {
	r := &Registry{
		ops: make(map[string]Operation),
	}
	r.seedBuiltin()
	return r
}

func (r *Registry) Register(op Operation) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if op.PermCode == "" {
		panic("opregistry: empty perm_code")
	}
	if _, exists := r.ops[op.PermCode]; exists {
		panic(fmt.Sprintf("opregistry: duplicate perm_code %q", op.PermCode))
	}
	r.ops[op.PermCode] = op
}

func (r *Registry) Exists(permCode string) bool {
	r.mu.RLock()
	defer r.mu.RUnlock()
	_, ok := r.ops[permCode]
	return ok
}

func (r *Registry) List() []Operation {
	r.mu.RLock()
	defer r.mu.RUnlock()
	out := make([]Operation, 0, len(r.ops))
	for _, op := range r.ops {
		out = append(out, op)
	}
	return out
}

func (r *Registry) seedBuiltin() {
	builtins := []Operation{
		{PermCode: "workspace.project.read", Module: "agent", Description: "查看工作台项目与会话", Scope: "workspace"},
		{PermCode: "workspace.project.write", Module: "agent", Description: "新建与编辑工作台项目", Scope: "workspace"},
		{PermCode: "workspace.chat.invoke", Module: "agent", Description: "发起智能体对话与确认写操作", Scope: "workspace"},
		{PermCode: "workspace.assistant.manage", Module: "assistant", Description: "配置个人微信助理通道", Scope: "workspace"},
		{PermCode: "workspace.connector.read", Module: "mcphub", Description: "查看可用连接器与本机桥接状态", Scope: "workspace"},
		{PermCode: "workspace.scheduler.manage", Module: "scheduler", Description: "管理定时任务", Scope: "workspace"},
		{PermCode: "workspace.dossier.read", Module: "dossier", Description: "查阅与下载卷宗库交付件", Scope: "workspace"},
		{PermCode: "career.profile.read", Module: "career", Description: "查看本人学生资料", Scope: "student"},
		{PermCode: "career.profile.write", Module: "career", Description: "编辑本人学生资料", Scope: "student"},
		{PermCode: "career.resume.read", Module: "career", Description: "查看本人简历", Scope: "student"},
		{PermCode: "career.resume.write", Module: "career", Description: "上传、解析和编辑本人简历", Scope: "student"},
		{PermCode: "career.resume.delete", Module: "career", Description: "删除本人简历", Scope: "student"},
		{PermCode: "career.assessment.read", Module: "career", Description: "查看本人职业兴趣测评", Scope: "student"},
		{PermCode: "career.assessment.write", Module: "career", Description: "提交职业兴趣测评", Scope: "student"},
		{PermCode: "career.recommendation.read", Module: "career", Description: "查看岗位推荐", Scope: "student"},
		{PermCode: "career.network.read", Module: "career", Description: "查看岗位技能网络", Scope: "student"},
		{PermCode: "career.job.read", Module: "career", Description: "查询招聘岗位", Scope: "student"},
		{PermCode: "career.sandbox.invoke", Module: "career", Description: "在本人求职沙箱中运行脚本、收发文件", Scope: "student"},
		{PermCode: "career.coach.invoke", Module: "career", Description: "使用求职助手", Scope: "student"},
		{PermCode: "career.admin.read", Module: "career", Description: "查看求职运营总览与网络版本", Scope: "tenant_admin"},
		{PermCode: "career.admin.manage", Module: "career", Description: "发布与回滚岗位网络版本", Scope: "tenant_admin"},
		{PermCode: "tenant.dashboard.read", Module: "audit", Description: "查看企业管理后台概览看板", Scope: "tenant_admin"},
		{PermCode: "admin.dashboard", Module: "audit", Description: "访问管理后台概览看板菜单", Scope: "tenant_admin"},
		{PermCode: "tenant.ai.model.list", Module: "gateway", Description: "查看与配置企业模型目录", Scope: "tenant_admin"},
		{PermCode: "tenant.device.list", Module: "mcphub", Description: "查看与管理桌面终端白名单", Scope: "tenant_admin"},
		{PermCode: "tenant.connector.list", Module: "mcphub", Description: "查看企业连接器管理菜单", Scope: "tenant_admin"},
		{PermCode: "tenant.event.list", Module: "eventhub", Description: "查看与配置事件流防风暴规则", Scope: "tenant_admin"},
		{PermCode: "tenant.connector.manage", Module: "mcphub", Description: "管理企业级 MCP 与主动事件规则", Scope: "tenant_admin"},
		{PermCode: "tenant.billing.read", Module: "billing", Description: "查看算力积分钱包与消耗流水", Scope: "tenant_admin"},
		{PermCode: "tenant.billing.usage", Module: "billing", Description: "访问钱包预算与三维限额菜单", Scope: "tenant_admin"},
		{PermCode: "tenant.billing.ledger", Module: "billing", Description: "访问账单流水与真实成本明细菜单", Scope: "tenant_admin"},
		{PermCode: "tenant.billing.quota", Module: "billing", Description: "配置部门与员工月度算力积分限额", Scope: "tenant_admin"},
		{PermCode: "system.org.list", Module: "iam", Description: "访问组织架构菜单", Scope: "tenant_admin"},
		{PermCode: "system.post.list", Module: "iam", Description: "访问岗位管理菜单", Scope: "tenant_admin"},
		{PermCode: "system.org.manage", Module: "iam", Description: "管理组织架构与岗位", Scope: "tenant_admin"},
		{PermCode: "system.user.list", Module: "iam", Description: "访问用户管理菜单", Scope: "tenant_admin"},
		{PermCode: "system.user.manage", Module: "iam", Description: "管理成员账号与外部身份映射", Scope: "tenant_admin"},
		{PermCode: "system.role.list", Module: "iam", Description: "访问角色管理菜单", Scope: "tenant_admin"},
		{PermCode: "system.role.manage", Module: "iam", Description: "管理角色权限与 AI 资源策略", Scope: "tenant_admin"},
		{PermCode: "system.config.list", Module: "audit", Description: "访问系统参数配置菜单", Scope: "tenant_admin"},
		{PermCode: "system.dict.list", Module: "audit", Description: "访问数据字典菜单", Scope: "tenant_admin"},
		{PermCode: "system.config.manage", Module: "audit", Description: "管理本企业系统参数与字典覆盖", Scope: "tenant_admin"},
		{PermCode: "system.log.list", Module: "audit", Description: "访问审计中心菜单", Scope: "tenant_admin"},
		{PermCode: "system.audit.read", Module: "audit", Description: "查阅操作审计与工具执行日志", Scope: "tenant_admin"},
		{PermCode: "platform.tenant.list", Module: "iam", Description: "访问平台 SaaS 租户管理菜单", Scope: "platform_admin"},
		{PermCode: "platform.tenant.manage", Module: "iam", Description: "管理 SaaS 租户与套餐", Scope: "platform_admin"},
		{PermCode: "platform.endpoint.manage", Module: "gateway", Description: "管理上游模型接入点与定价", Scope: "platform_admin"},
		{PermCode: "platform.wallet.grant", Module: "billing", Description: "执行租户算力积分充值与赠送", Scope: "platform_admin"},
		{PermCode: "platform.config.manage", Module: "audit", Description: "管理平台全局参数与数据字典", Scope: "platform_admin"},
	}
	for _, op := range builtins {
		r.Register(op)
	}
}

var Default = New()
