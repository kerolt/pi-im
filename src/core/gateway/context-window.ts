import type { ContextUsage } from "@earendil-works/pi-coding-agent";

/**
 * 上下文占用的展示文案。会话未加载时没有 usage，
 * 压缩后或尚未产生模型响应时 tokens 与 percent 为空。
 */
export function formatContextWindow(usage: ContextUsage | undefined): string {
  if (usage === undefined) return "上下文窗口：未加载";

  const window = `${formatTokens(usage.contextWindow)} tokens`;

  if (usage.tokens === null || usage.percent === null) {
    return `上下文窗口：待统计 / ${window}`;
  }

  return `上下文窗口：${formatTokens(usage.tokens)} / ${window}（${Math.round(usage.percent)}%）`;
}

/** 千位分隔，便于在聊天里读大数。 */
function formatTokens(tokens: number): string {
  return tokens.toLocaleString("en-US");
}
