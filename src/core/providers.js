/**
 * 模型服务商预设。
 *
 * 只填「接口地址 + 常用模型名」，不涉及任何密钥；用户点一下即可切换。
 * 这些都是 OpenAI Chat Completions 兼容端点——迹理的智能解析只依赖这个协议。
 */
export const PROVIDERS = [
  { id: "dashscope", name: "通义千问", category: "国内", baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1", model: "qwen-plus" },
  { id: "deepseek", name: "DeepSeek", category: "国内", baseUrl: "https://api.deepseek.com/v1", model: "deepseek-chat" },
  { id: "moonshot", name: "Kimi（月之暗面）", category: "国内", baseUrl: "https://api.moonshot.cn/v1", model: "moonshot-v1-8k" },
  { id: "hunyuan", name: "腾讯混元", category: "国内", baseUrl: "https://api.hunyuan.cloud.tencent.com/v1", model: "hunyuan-turbos-latest" },
  { id: "minimax", name: "MiniMax", category: "国内", baseUrl: "https://api.minimaxi.com/v1", model: "MiniMax-Text-01" },
  { id: "stepfun", name: "阶跃星辰", category: "国内", baseUrl: "https://api.stepfun.com/v1", model: "step-1-8k" },
  { id: "baichuan", name: "百川智能", category: "国内", baseUrl: "https://api.baichuan-ai.com/v1", model: "Baichuan4" },
  { id: "lingyi", name: "零一万物", category: "国内", baseUrl: "https://api.lingyiwanwu.com/v1", model: "yi-large" },
  { id: "zhipu", name: "智谱 GLM", category: "国内", baseUrl: "https://open.bigmodel.cn/api/paas/v4", model: "glm-4-plus" },
  { id: "volcengine", name: "火山方舟（豆包）", category: "国内", baseUrl: "https://ark.cn-beijing.volces.com/api/v3", model: "doubao-1-5-pro-32k" },
  { id: "siliconflow", name: "硅基流动", category: "聚合", baseUrl: "https://api.siliconflow.cn/v1", model: "Qwen/Qwen2.5-7B-Instruct" },
  { id: "openrouter", name: "OpenRouter", category: "聚合", baseUrl: "https://openrouter.ai/api/v1", model: "openai/gpt-4o-mini" },
  { id: "openai", name: "OpenAI", category: "海外", baseUrl: "https://api.openai.com/v1", model: "gpt-4.1-mini" },
  { id: "gemini", name: "Google Gemini", category: "海外", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", model: "gemini-2.5-flash" },
  { id: "groq", name: "Groq", category: "海外", baseUrl: "https://api.groq.com/openai/v1", model: "llama-3.3-70b-versatile" },
  { id: "together", name: "Together AI", category: "海外", baseUrl: "https://api.together.xyz/v1", model: "meta-llama/Llama-3.3-70B-Instruct-Turbo" },
  { id: "mistral", name: "Mistral", category: "海外", baseUrl: "https://api.mistral.ai/v1", model: "mistral-small-latest" },
  { id: "perplexity", name: "Perplexity", category: "海外", baseUrl: "https://api.perplexity.ai", model: "sonar" },
  { id: "cerebras", name: "Cerebras", category: "海外", baseUrl: "https://api.cerebras.ai/v1", model: "llama-3.3-70b" },
  { id: "fireworks", name: "Fireworks", category: "海外", baseUrl: "https://api.fireworks.ai/inference/v1", model: "accounts/fireworks/models/llama-v3p3-70b-instruct" },
];

/**
 * 按关键词过滤服务商：匹配名称、分类、模型名，大小写不敏感。
 * @param {string} query
 * @returns {typeof PROVIDERS}
 */
export function filterProviders(query) {
  const needle = String(query ?? "").trim().toLowerCase();
  if (!needle) return PROVIDERS;

  return PROVIDERS.filter((provider) =>
    [provider.name, provider.category, provider.model, provider.baseUrl, provider.id]
      .join(" ")
      .toLowerCase()
      .includes(needle),
  );
}

/**
 * 按 id 取服务商。
 * @param {string} id
 */
export function getProvider(id) {
  return PROVIDERS.find((provider) => provider.id === id) ?? null;
}
