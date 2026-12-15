export interface ServerGeminiStatus {
  configured: boolean;
  source: string;
  runtime?: string;
}

export interface ServerGeminiPingResult {
  ok: boolean;
  configured: boolean;
  status: number;
  modelUsed?: string;
  source: string;
  runtime?: string;
  message: string;
}

export async function fetchServerGeminiStatus(
  signal?: AbortSignal
): Promise<ServerGeminiStatus> {
  try {
    const res = await fetch('/api/gemini/status', { signal });
    if (!res.ok) {
      return { configured: false, source: `Server returned HTTP ${res.status}` };
    }
    const data = (await res.json()) as {
      configured?: boolean;
      source?: string;
      runtime?: string;
    };
    return {
      configured: Boolean(data?.configured),
      source:
        data?.source ||
        (data?.configured ? 'Server Environment (GEMINI_API_KEY)' : 'None'),
      runtime: typeof data?.runtime === 'string' ? data.runtime : undefined,
    };
  } catch {
    return { configured: false, source: 'Unavailable' };
  }
}

export async function pingServerGeminiHealth(
  signal?: AbortSignal
): Promise<ServerGeminiPingResult> {
  try {
    const res = await fetch('/api/gemini/ping', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({}),
    });
    const text = await res.text().catch(() => '');
    const parsed = text.trim() ? (JSON.parse(text) as Partial<ServerGeminiPingResult>) : null;
    if (parsed && typeof parsed === 'object') {
      return {
        ok: Boolean(parsed.ok),
        configured: Boolean(parsed.configured),
        status: typeof parsed.status === 'number' ? parsed.status : res.status,
        modelUsed: typeof parsed.modelUsed === 'string' ? parsed.modelUsed : undefined,
        source:
          typeof parsed.source === 'string'
            ? parsed.source
            : 'Server Environment (GEMINI_API_KEY)',
        runtime: typeof parsed.runtime === 'string' ? parsed.runtime : undefined,
        message:
          typeof parsed.message === 'string'
            ? parsed.message
            : res.ok
              ? 'Server AI connectivity verified.'
              : `Server returned HTTP ${res.status}`,
      };
    }
    return {
      ok: false,
      configured: true,
      status: res.status || 502,
      source: 'Unavailable',
      message: `Unexpected server ping response (HTTP ${res.status}).`,
    };
  } catch (err) {
    if (
      err instanceof DOMException &&
      (err.name === 'TimeoutError' || err.name === 'AbortError')
    ) {
      throw err;
    }
    return {
      ok: false,
      configured: false,
      status: 500,
      source: 'Unavailable',
      message: err instanceof Error ? err.message : String(err),
    };
  }
}

export interface GeminiQuotaInfo {
  scope: 'daily' | 'minute' | 'general';
  cooldownMs: number;
  userMessage: string;
}

export function parseGeminiQuotaInfo(
  errorBody: string,
  feature: 'audio' | 'text' = 'text'
): GeminiQuotaInfo {
  const secMatch = errorBody.match(/"retryDelay"\s*:\s*"(\d+)s"/i);
  const retrySeconds = secMatch?.[1] ? Number(secMatch[1]) : 0;

  const isDaily =
    /PerDay|daily|free_tier_requests/i.test(errorBody) ||
    (Number.isFinite(retrySeconds) && retrySeconds >= 1800);
  const isMinute =
    !isDaily &&
    (/PerMinute|per_minute|minute|RPM/i.test(errorBody) ||
      (Number.isFinite(retrySeconds) && retrySeconds > 0 && retrySeconds < 1800));

  if (feature === 'audio') {
    const cooldownMs =
      Number.isFinite(retrySeconds) && retrySeconds > 0
        ? Math.min(10 * 60 * 1000, Math.max(35 * 1000, retrySeconds * 1000))
        : isDaily
          ? 60 * 1000
          : 45 * 1000;

    const waitHint =
      Number.isFinite(retrySeconds) && retrySeconds >= 25 && retrySeconds <= 90
        ? `retry in ~${retrySeconds} seconds`
        : 'retry in 30–60 seconds';

    if (isDaily) {
      return {
        scope: 'daily',
        cooldownMs,
        userMessage: `Free audio quota is temporarily cooling down — please ${waitHint} (or later if the daily free limit was reached).`,
      };
    }
    return {
      scope: isMinute ? 'minute' : 'general',
      cooldownMs,
      userMessage: `Free audio quota is temporarily cooling down — please ${waitHint}.`,
    };
  }

  const cooldownMs =
    Number.isFinite(retrySeconds) && retrySeconds > 0
      ? Math.min(12 * 60 * 60 * 1000, Math.max(45 * 1000, retrySeconds * 1000))
      : isDaily
        ? 4 * 60 * 60 * 1000
        : isMinute
          ? 2 * 60 * 1000
          : 15 * 60 * 1000;

  const fallbackLabel = 'Using cached entries & built-in Arabic fallback cleanly.';

  if (isDaily) {
    return {
      scope: 'daily',
      cooldownMs,
      userMessage: `Gemini free daily quota was reached (HTTP 429). ${fallbackLabel}`,
    };
  }
  if (isMinute) {
    return {
      scope: 'minute',
      cooldownMs,
      userMessage: `Gemini free per-minute quota was reached (HTTP 429). ${fallbackLabel}`,
    };
  }
  return {
    scope: 'general',
    cooldownMs,
    userMessage: `Gemini free daily/minute quota was reached (HTTP 429). ${fallbackLabel}`,
  };
}

let lastQuotaNoticeAt = 0;

export function notifyGeminiQuotaNotice(message: string): void {
  if (typeof window === 'undefined') return;
  const now = Date.now();
  if (now - lastQuotaNoticeAt < 4000) return;
  lastQuotaNoticeAt = now;
  window.dispatchEvent(
    new CustomEvent('qalam:quota-notice', { detail: { message } })
  );
}
