/** 当前 UTC 时间，统一使用 ISO 8601 格式。 */
export function nowIso(): string {
  return new Date().toISOString();
}
