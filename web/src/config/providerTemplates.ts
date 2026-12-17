import type { ModelCapabilityKey } from '@/types/domain';

export type ProviderProtocol = 'openai_chat' | 'openai_responses' | 'anthropic_messages' | 'gemini';
export type ProviderTemplateGroup = 'china' | 'global' | 'local' | 'custom';

export interface QuickEndpointOption {
  id: string;
  labelZh: string;
  labelEn: string;
  protocol: ProviderProtocol;
  baseUrl: string;
}

export interface RecommendedModelPreset {
  modelCode: string;
  displayName: string;
  contextWindow: string;
  capabilities: ModelCapabilityKey[];
  costInputYuan?: string;
  costOutputYuan?: string;
  inputPriceYuan?: string;
  outputPriceYuan?: string;
}

export interface ProviderTemplate {
  id: string;
  badge: string;
  group: ProviderTemplateGroup;
  code: string;
  nameZh: string;
  nameEn: string;
  defaultDisplayNameZh: string;
  defaultDisplayNameEn: string;
  tagZh: string;
  tagEn: string;
  protocol: ProviderProtocol;
  baseUrl: string;
  apiKeyPlaceholder: string;
  consoleUrl?: string;
  docsUrl?: string;
  quickEndpoints: QuickEndpointOption[];
  recommendedModels: RecommendedModelPreset[];
}

export const PROTOCOL_OPTIONS: ReadonlyArray<{
  value: ProviderProtocol;
  label: string;
}> = [
  { value: 'openai_chat', label: 'OpenAI Completions' },
  { value: 'openai_responses', label: 'OpenAI Responses' },
  { value: 'anthropic_messages', label: 'Anthropic Messages' },
  { value: 'gemini', label: 'Google Gemini' },
];

export const PROVIDER_TEMPLATES: ProviderTemplate[] = [
  {
    id: 'deepseek',
    badge: 'DS',
    group: 'china',
    code: 'deepseek',
    nameZh: 'DeepSeek',
    nameEn: 'DeepSeek',
    defaultDisplayNameZh: 'DeepSeek',
    defaultDisplayNameEn: 'DeepSeek',
    tagZh: '深度求索',
    tagEn: 'Reasoning & Chat',
    protocol: 'openai_chat',
    baseUrl: 'https://api.deepseek.com',
    apiKeyPlaceholder: 'sk-...',
    consoleUrl: 'https://platform.deepseek.com/api_keys',
    docsUrl: 'https://api-docs.deepseek.com/zh-cn/',
    quickEndpoints: [
      {
        id: 'ds-openai',
        labelZh: 'DeepSeek 官方 · OpenAI',
        labelEn: 'DeepSeek Official · OpenAI',
        protocol: 'openai_chat',
        baseUrl: 'https://api.deepseek.com',
      },
      {
        id: 'ds-anthropic',
        labelZh: 'DeepSeek · Anthropic 兼容',
        labelEn: 'DeepSeek · Anthropic',
        protocol: 'anthropic_messages',
        baseUrl: 'https://api.deepseek.com/anthropic',
      },
    ],
    recommendedModels: [
      {
        modelCode: 'deepseek-chat',
        displayName: 'DeepSeek-V3 (Chat)',
        contextWindow: '128K',
        capabilities: ['tool_call', 'structured_output', 'prompt_cache'],
        costInputYuan: '1.00',
        costOutputYuan: '2.00',
        inputPriceYuan: '2.00',
        outputPriceYuan: '4.00',
      },
      {
        modelCode: 'deepseek-reasoner',
        displayName: 'DeepSeek-R1 (Reasoner)',
        contextWindow: '128K',
        capabilities: ['reasoning', 'tool_call', 'prompt_cache'],
        costInputYuan: '2.00',
        costOutputYuan: '8.00',
        inputPriceYuan: '4.00',
        outputPriceYuan: '16.00',
      },
    ],
  },
  {
    id: 'aliyun-dashscope',
    badge: 'QW',
    group: 'china',
    code: 'aliyun-dashscope',
    nameZh: '阿里云百炼（通义千问）',
    nameEn: 'Alibaba DashScope (Qwen)',
    defaultDisplayNameZh: '阿里云百炼',
    defaultDisplayNameEn: 'Alibaba DashScope',
    tagZh: '通义全系列',
    tagEn: 'Qwen Series',
    protocol: 'openai_chat',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    apiKeyPlaceholder: 'sk-...',
    consoleUrl: 'https://bailian.console.aliyun.com/?apiKey=1#/api-key',
    docsUrl: 'https://help.aliyun.com/zh/model-studio/getting-started/first-api-call-to-qwen',
    quickEndpoints: [
      {
        id: 'qw-cn',
        labelZh: '百炼北京节点 · OpenAI',
        labelEn: 'DashScope CN · OpenAI',
        protocol: 'openai_chat',
        baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
      },
      {
        id: 'qw-intl',
        labelZh: '百炼国际节点 · OpenAI',
        labelEn: 'DashScope Intl · OpenAI',
        protocol: 'openai_chat',
        baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
      },
      {
        id: 'qw-anthropic',
        labelZh: '百炼 · Anthropic 兼容',
        labelEn: 'DashScope · Anthropic',
        protocol: 'anthropic_messages',
        baseUrl: 'https://dashscope.aliyuncs.com/apps/anthropic',
      },
    ],
    recommendedModels: [
      {
        modelCode: 'qwen-plus',
        displayName: '通义千问 Qwen-Plus',
        contextWindow: '128K',
        capabilities: ['tool_call', 'reasoning', 'structured_output', 'prompt_cache'],
        costInputYuan: '0.80',
        costOutputYuan: '2.00',
        inputPriceYuan: '1.60',
        outputPriceYuan: '4.00',
      },
      {
        modelCode: 'qwen-max',
        displayName: '通义千问 Qwen-Max',
        contextWindow: '128K',
        capabilities: ['tool_call', 'structured_output', 'prompt_cache'],
        costInputYuan: '2.40',
        costOutputYuan: '9.60',
        inputPriceYuan: '4.00',
        outputPriceYuan: '12.00',
      },
      {
        modelCode: 'qwen-vl-max',
        displayName: '通义千问 Qwen-VL-Max',
        contextWindow: '128K',
        capabilities: ['vision', 'tool_call', 'structured_output'],
        costInputYuan: '1.50',
        costOutputYuan: '4.50',
        inputPriceYuan: '3.00',
        outputPriceYuan: '9.00',
      },
    ],
  },
  {
    id: 'volcengine-ark',
    badge: 'ARK',
    group: 'china',
    code: 'volcengine-ark',
    nameZh: '火山方舟（豆包）',
    nameEn: 'Volcengine Ark (Doubao)',
    defaultDisplayNameZh: '火山方舟',
    defaultDisplayNameEn: 'Volcengine Ark',
    tagZh: '字节企业专线',
    tagEn: 'ByteDance Ark',
    protocol: 'openai_chat',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    apiKeyPlaceholder: '输入火山方舟 API Key',
    consoleUrl: 'https://console.volcengine.com/ark/region:ark+cn-beijing/apiKey',
    docsUrl: 'https://www.volcengine.com/docs/82379/1399008',
    quickEndpoints: [
      {
        id: 'ark-chat',
        labelZh: '火山方舟北京 · OpenAI',
        labelEn: 'Ark Beijing · OpenAI',
        protocol: 'openai_chat',
        baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
      },
      {
        id: 'ark-responses',
        labelZh: '火山方舟北京 · Responses',
        labelEn: 'Ark Beijing · Responses',
        protocol: 'openai_responses',
        baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
      },
    ],
    recommendedModels: [
      {
        modelCode: 'doubao-1-5-pro-32k-250115',
        displayName: '豆包 Doubao-1.5-Pro',
        contextWindow: '32K',
        capabilities: ['tool_call', 'structured_output'],
        costInputYuan: '0.80',
        costOutputYuan: '2.00',
        inputPriceYuan: '1.60',
        outputPriceYuan: '4.00',
      },
      {
        modelCode: 'deepseek-r1-250120',
        displayName: '火山方舟 DeepSeek-R1',
        contextWindow: '128K',
        capabilities: ['reasoning', 'tool_call'],
        costInputYuan: '2.00',
        costOutputYuan: '8.00',
        inputPriceYuan: '4.00',
        outputPriceYuan: '16.00',
      },
    ],
  },
  {
    id: 'zhipu-glm',
    badge: 'GLM',
    group: 'china',
    code: 'zhipu-glm',
    nameZh: '智谱开放平台（GLM）',
    nameEn: 'Zhipu AI (GLM)',
    defaultDisplayNameZh: '智谱 GLM',
    defaultDisplayNameEn: 'Zhipu GLM',
    tagZh: '政企常用',
    tagEn: 'GLM Series',
    protocol: 'openai_chat',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    apiKeyPlaceholder: '输入智谱 API Key',
    consoleUrl: 'https://open.bigmodel.cn/usercenter/proj-mgmt/apikeys',
    docsUrl: 'https://open.bigmodel.cn/dev/api/normal-model/glm-4',
    quickEndpoints: [
      {
        id: 'glm-openai',
        labelZh: '智谱官方 · OpenAI',
        labelEn: 'Zhipu Official · OpenAI',
        protocol: 'openai_chat',
        baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
      },
      {
        id: 'glm-anthropic',
        labelZh: '智谱 · Anthropic 兼容',
        labelEn: 'Zhipu · Anthropic',
        protocol: 'anthropic_messages',
        baseUrl: 'https://open.bigmodel.cn/api/anthropic',
      },
    ],
    recommendedModels: [
      {
        modelCode: 'glm-4-plus',
        displayName: '智谱 GLM-4-Plus',
        contextWindow: '128K',
        capabilities: ['tool_call', 'structured_output'],
      },
      {
        modelCode: 'glm-4v-plus',
        displayName: '智谱 GLM-4V-Plus',
        contextWindow: '128K',
        capabilities: ['vision', 'tool_call'],
      },
    ],
  },
  {
    id: 'moonshot-kimi',
    badge: 'KM',
    group: 'china',
    code: 'moonshot-kimi',
    nameZh: '月之暗面（Kimi）',
    nameEn: 'Moonshot AI (Kimi)',
    defaultDisplayNameZh: '月之暗面 Kimi',
    defaultDisplayNameEn: 'Moonshot Kimi',
    tagZh: '超长文档卷宗',
    tagEn: 'Long Context',
    protocol: 'openai_chat',
    baseUrl: 'https://api.moonshot.cn/v1',
    apiKeyPlaceholder: 'sk-...',
    consoleUrl: 'https://platform.moonshot.cn/console/api-keys',
    docsUrl: 'https://platform.moonshot.cn/docs/intro',
    quickEndpoints: [
      {
        id: 'kimi-openai',
        labelZh: 'Kimi 官方 · OpenAI',
        labelEn: 'Kimi Official · OpenAI',
        protocol: 'openai_chat',
        baseUrl: 'https://api.moonshot.cn/v1',
      },
      {
        id: 'kimi-anthropic',
        labelZh: 'Kimi · Anthropic 兼容',
        labelEn: 'Kimi · Anthropic',
        protocol: 'anthropic_messages',
        baseUrl: 'https://api.moonshot.cn/anthropic',
      },
    ],
    recommendedModels: [
      {
        modelCode: 'kimi-k2-0711-preview',
        displayName: 'Kimi K2',
        contextWindow: '128K',
        capabilities: ['tool_call', 'structured_output'],
      },
      {
        modelCode: 'moonshot-v1-128k',
        displayName: 'Moonshot v1 128K',
        contextWindow: '128K',
        capabilities: ['tool_call', 'structured_output'],
      },
    ],
  },
  {
    id: 'siliconflow',
    badge: 'SF',
    group: 'china',
    code: 'siliconflow',
    nameZh: '硅基流动（SiliconFlow）',
    nameEn: 'SiliconFlow',
    defaultDisplayNameZh: '硅基流动',
    defaultDisplayNameEn: 'SiliconFlow',
    tagZh: '开源模型聚合',
    tagEn: 'Model Hub',
    protocol: 'openai_chat',
    baseUrl: 'https://api.siliconflow.cn/v1',
    apiKeyPlaceholder: 'sk-...',
    consoleUrl: 'https://cloud.siliconflow.cn/account/ak',
    docsUrl: 'https://docs.siliconflow.cn/cn/userguide/introduction',
    quickEndpoints: [
      {
        id: 'sf-cn',
        labelZh: '硅基流动国内站 · OpenAI',
        labelEn: 'SiliconFlow CN · OpenAI',
        protocol: 'openai_chat',
        baseUrl: 'https://api.siliconflow.cn/v1',
      },
      {
        id: 'sf-intl',
        labelZh: '硅基流动国际站 · OpenAI',
        labelEn: 'SiliconFlow Intl · OpenAI',
        protocol: 'openai_chat',
        baseUrl: 'https://api.siliconflow.com/v1',
      },
    ],
    recommendedModels: [
      {
        modelCode: 'deepseek-ai/DeepSeek-V3',
        displayName: 'DeepSeek-V3 (SiliconFlow)',
        contextWindow: '128K',
        capabilities: ['tool_call', 'structured_output'],
      },
      {
        modelCode: 'Qwen/Qwen2.5-72B-Instruct',
        displayName: 'Qwen2.5-72B-Instruct',
        contextWindow: '128K',
        capabilities: ['tool_call', 'structured_output'],
      },
    ],
  },
  {
    id: 'tencent-hunyuan',
    badge: 'HY',
    group: 'china',
    code: 'tencent-hunyuan',
    nameZh: '腾讯混元（Hunyuan）',
    nameEn: 'Tencent Hunyuan',
    defaultDisplayNameZh: '腾讯混元',
    defaultDisplayNameEn: 'Tencent Hunyuan',
    tagZh: '腾讯云生态',
    tagEn: 'Tencent Cloud',
    protocol: 'openai_chat',
    baseUrl: 'https://api.hunyuan.cloud.tencent.com/v1',
    apiKeyPlaceholder: 'sk-...',
    consoleUrl: 'https://console.cloud.tencent.com/hunyuan/api-key',
    docsUrl: 'https://cloud.tencent.com/document/product/1729/111007',
    quickEndpoints: [
      {
        id: 'hy-openai',
        labelZh: '混元官方 · OpenAI',
        labelEn: 'Hunyuan Official · OpenAI',
        protocol: 'openai_chat',
        baseUrl: 'https://api.hunyuan.cloud.tencent.com/v1',
      },
    ],
    recommendedModels: [
      {
        modelCode: 'hunyuan-turbos-latest',
        displayName: '混元 TurboS',
        contextWindow: '128K',
        capabilities: ['tool_call', 'structured_output'],
      },
      {
        modelCode: 'hunyuan-t1-latest',
        displayName: '混元 T1 深度推理',
        contextWindow: '128K',
        capabilities: ['reasoning', 'tool_call'],
      },
    ],
  },
  {
    id: 'openai',
    badge: 'OA',
    group: 'global',
    code: 'openai',
    nameZh: 'OpenAI 官方',
    nameEn: 'OpenAI',
    defaultDisplayNameZh: 'OpenAI',
    defaultDisplayNameEn: 'OpenAI',
    tagZh: 'GPT / Responses',
    tagEn: 'GPT / Responses',
    protocol: 'openai_responses',
    baseUrl: 'https://api.openai.com/v1',
    apiKeyPlaceholder: 'sk-proj-...',
    consoleUrl: 'https://platform.openai.com/api-keys',
    docsUrl: 'https://platform.openai.com/docs/api-reference/responses',
    quickEndpoints: [
      {
        id: 'oa-responses',
        labelZh: 'OpenAI · Responses',
        labelEn: 'OpenAI · Responses',
        protocol: 'openai_responses',
        baseUrl: 'https://api.openai.com/v1',
      },
      {
        id: 'oa-chat',
        labelZh: 'OpenAI · Completions',
        labelEn: 'OpenAI · Completions',
        protocol: 'openai_chat',
        baseUrl: 'https://api.openai.com/v1',
      },
    ],
    recommendedModels: [
      {
        modelCode: 'gpt-4.1',
        displayName: 'GPT-4.1',
        contextWindow: '1M',
        capabilities: ['tool_call', 'vision', 'structured_output', 'prompt_cache'],
      },
      {
        modelCode: 'gpt-4o',
        displayName: 'GPT-4o',
        contextWindow: '128K',
        capabilities: ['tool_call', 'vision', 'structured_output', 'prompt_cache'],
      },
    ],
  },
  {
    id: 'anthropic',
    badge: 'CL',
    group: 'global',
    code: 'anthropic',
    nameZh: 'Anthropic（Claude）',
    nameEn: 'Anthropic (Claude)',
    defaultDisplayNameZh: 'Anthropic Claude',
    defaultDisplayNameEn: 'Anthropic Claude',
    tagZh: '长文与工程推理',
    tagEn: 'Claude Messages',
    protocol: 'anthropic_messages',
    baseUrl: 'https://api.anthropic.com',
    apiKeyPlaceholder: 'sk-ant-...',
    consoleUrl: 'https://console.anthropic.com/settings/keys',
    docsUrl: 'https://docs.anthropic.com/en/api/messages',
    quickEndpoints: [
      {
        id: 'cl-official',
        labelZh: 'Anthropic 官方 · Messages',
        labelEn: 'Anthropic Official · Messages',
        protocol: 'anthropic_messages',
        baseUrl: 'https://api.anthropic.com',
      },
    ],
    recommendedModels: [
      {
        modelCode: 'claude-sonnet-4-5',
        displayName: 'Claude Sonnet 4.5',
        contextWindow: '200K',
        capabilities: ['tool_call', 'vision', 'reasoning', 'structured_output', 'prompt_cache'],
      },
    ],
  },
  {
    id: 'google-gemini',
    badge: 'GM',
    group: 'global',
    code: 'google-gemini',
    nameZh: 'Google Gemini',
    nameEn: 'Google Gemini',
    defaultDisplayNameZh: 'Google Gemini',
    defaultDisplayNameEn: 'Google Gemini',
    tagZh: '百万上下文多模态',
    tagEn: '1M Multimodal',
    protocol: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    apiKeyPlaceholder: 'AIza...',
    consoleUrl: 'https://aistudio.google.com/apikey',
    docsUrl: 'https://ai.google.dev/gemini-api/docs',
    quickEndpoints: [
      {
        id: 'gm-native',
        labelZh: 'Gemini 官方原生协议',
        labelEn: 'Gemini Native API',
        protocol: 'gemini',
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
      },
      {
        id: 'gm-openai',
        labelZh: 'Gemini · OpenAI 兼容',
        labelEn: 'Gemini · OpenAI Compat',
        protocol: 'openai_chat',
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
      },
    ],
    recommendedModels: [
      {
        modelCode: 'gemini-2.5-pro',
        displayName: 'Gemini 2.5 Pro',
        contextWindow: '1M',
        capabilities: ['tool_call', 'vision', 'reasoning', 'structured_output'],
      },
      {
        modelCode: 'gemini-2.5-flash',
        displayName: 'Gemini 2.5 Flash',
        contextWindow: '1M',
        capabilities: ['tool_call', 'vision', 'structured_output'],
      },
    ],
  },
  {
    id: 'openrouter',
    badge: 'OR',
    group: 'global',
    code: 'openrouter',
    nameZh: 'OpenRouter（全球聚合）',
    nameEn: 'OpenRouter',
    defaultDisplayNameZh: 'OpenRouter',
    defaultDisplayNameEn: 'OpenRouter',
    tagZh: '多模型统一网关',
    tagEn: 'Unified Gateway',
    protocol: 'openai_chat',
    baseUrl: 'https://openrouter.ai/api/v1',
    apiKeyPlaceholder: 'sk-or-v1-...',
    consoleUrl: 'https://openrouter.ai/settings/keys',
    docsUrl: 'https://openrouter.ai/docs/quickstart',
    quickEndpoints: [
      {
        id: 'or-openai',
        labelZh: 'OpenRouter · OpenAI',
        labelEn: 'OpenRouter · OpenAI',
        protocol: 'openai_chat',
        baseUrl: 'https://openrouter.ai/api/v1',
      },
    ],
    recommendedModels: [
      {
        modelCode: 'anthropic/claude-sonnet-4.5',
        displayName: 'Claude Sonnet 4.5 (OR)',
        contextWindow: '200K',
        capabilities: ['tool_call', 'vision', 'reasoning'],
      },
      {
        modelCode: 'openai/gpt-4.1',
        displayName: 'GPT-4.1 (OR)',
        contextWindow: '1M',
        capabilities: ['tool_call', 'vision', 'structured_output'],
      },
    ],
  },
  {
    id: 'ollama',
    badge: 'OL',
    group: 'local',
    code: 'ollama-local',
    nameZh: 'Ollama / vLLM（内网私有化）',
    nameEn: 'Ollama / vLLM (Private)',
    defaultDisplayNameZh: '内网算力节点',
    defaultDisplayNameEn: 'Private Local LLM',
    tagZh: '内网离线算力',
    tagEn: 'On-Premise',
    protocol: 'openai_chat',
    baseUrl: 'http://127.0.0.1:11434/v1',
    apiKeyPlaceholder: 'ollama（内网无需鉴权可填任意占位字符）',
    docsUrl: 'https://github.com/ollama/ollama/blob/main/docs/openai.md',
    quickEndpoints: [
      {
        id: 'ol-11434',
        labelZh: 'Ollama 本机 · 11434',
        labelEn: 'Ollama Local · 11434',
        protocol: 'openai_chat',
        baseUrl: 'http://127.0.0.1:11434/v1',
      },
      {
        id: 'vllm-8000',
        labelZh: 'vLLM 推理引擎 · 8000',
        labelEn: 'vLLM Engine · 8000',
        protocol: 'openai_chat',
        baseUrl: 'http://127.0.0.1:8000/v1',
      },
    ],
    recommendedModels: [
      {
        modelCode: 'qwen2.5:32b',
        displayName: 'Qwen2.5 32B (Local)',
        contextWindow: '32K',
        capabilities: ['tool_call', 'structured_output'],
      },
      {
        modelCode: 'deepseek-r1:32b',
        displayName: 'DeepSeek-R1 32B (Local)',
        contextWindow: '64K',
        capabilities: ['reasoning'],
      },
    ],
  },
  {
    id: 'custom',
    badge: 'CU',
    group: 'custom',
    code: '',
    nameZh: '自定义服务商',
    nameEn: 'Custom Provider',
    defaultDisplayNameZh: '',
    defaultDisplayNameEn: '',
    tagZh: '中转网关 / NewAPI / OneAPI',
    tagEn: 'Custom Gateway / Proxy',
    protocol: 'openai_chat',
    baseUrl: '',
    apiKeyPlaceholder: 'sk-...',
    quickEndpoints: [],
    recommendedModels: [],
  },
];

export function findProviderTemplate(
  presetId?: string,
  code?: string,
  baseUrl?: string,
): ProviderTemplate | undefined {
  const cleanPreset = (presetId ?? '').trim().toLowerCase();
  if (cleanPreset) {
    const byPreset = PROVIDER_TEMPLATES.find((tpl) => tpl.id === cleanPreset);
    if (byPreset) return byPreset;
  }
  const cleanCode = (code ?? '').trim().toLowerCase();
  const cleanUrl = (baseUrl ?? '').trim().replace(/\/+$/, '').toLowerCase();
  return PROVIDER_TEMPLATES.find((tpl) => {
    if (tpl.id === 'custom') return false;
    if (cleanCode && (tpl.code === cleanCode || tpl.id === cleanCode || cleanCode.startsWith(`${tpl.code}-`))) {
      return true;
    }
    if (!cleanUrl) return false;
    if (tpl.baseUrl && cleanUrl.startsWith(tpl.baseUrl.toLowerCase())) return true;
    return tpl.quickEndpoints.some((qe) => cleanUrl.startsWith(qe.baseUrl.toLowerCase()));
  });
}
