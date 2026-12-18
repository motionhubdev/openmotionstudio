/** Only classify explicit throttling. A quota, authentication or billing error can need a different fix. */
export function isRateLimit(text: string, code?: number): boolean {
  return code === 429 || /\brate[ _-]?limit(?:ed|ing|s)?(?:[ _-](?:exceeded|error))?\b|\btoo many requests\b|\bis limiting requests\b|(?:^|\bhttp(?:\/[\d.]+)?\s*|\bstatus(?: code)?[ :=]+|\banswered\s+)429\b|请求过于频繁|触发限流/i.test(text.trim());
}

/** Preserve the original deadline through reloads. Never infer a model cooldown from a plan renewal. */
export function retryDeadline(text: string, data?: unknown, now = Date.now()): number | undefined {
  const fields = data && typeof data === 'object' ? data as Record<string, unknown> : {};
  const headers = fields.headers && typeof fields.headers === 'object' ? fields.headers as Record<string, unknown> : {};
  const after = fields.retryAfter ?? fields.retry_after ?? fields['retry-after'] ?? fields['Retry-After'] ?? headers['retry-after'] ?? headers['Retry-After'];
  const ms = fields.retryAfterMs ?? fields.retry_after_ms;
  const match = /(?:retry[- ]after[: ]+|(?:retry|try again) in\s+)(\d+(?:\.\d+)?)\s*(ms|milliseconds?|s|seconds?|m|minutes?|h|hours?)?\b/i.exec(text);
  let delay: number;
  if (typeof ms === 'number') delay = ms;
  else if (typeof after === 'number' || (typeof after === 'string' && /^\d+(\.\d+)?$/.test(after))) delay = Number(after) * 1000;
  else if (typeof after === 'string') delay = Date.parse(after) - now;
  else if (match) delay = Number(match[1]) * (/^(ms|millisecond)/i.test(match[2] ?? '') ? 1 : /^h/i.test(match[2] ?? '') ? 3600000 : /^m/i.test(match[2] ?? '') ? 60000 : 1000);
  else return undefined;
  return Number.isFinite(delay) && delay > 0 && delay <= 86400000 ? now + Math.ceil(delay) : undefined;
}

export interface Throttle {
  agent: string;
  name: string;
  model?: string;
  modelName?: string;
  retryAt?: number;
  canSchedule?: boolean;
}

export interface GrokUsage {
  usedPercent: number;
  period: string;
  resetsAt?: string;
}
