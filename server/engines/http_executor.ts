import crypto from 'node:crypto';
import { ENGINE_LIMITS } from '../core/config.js';
import { ExecutionOutput, HttpMethod, KeyValueItem } from '../core/types.js';
import { redactHeaders, SsrfPolicyOptions, SsrfProtectionError, validateTargetUrl } from '../security/ssrf.js';

export interface ExecuteHttpRequestInput {
  requestName: string;
  method: HttpMethod;
  url: string;
  headers?: KeyValueItem[];
  queryParams?: KeyValueItem[];
  body?: string;
  timeoutMs?: number;
  maxResponseBytes?: number;
  redactSecrets?: boolean;
  ssrfPolicy?: SsrfPolicyOptions;
  envVariables?: Record<string, string>;
  baseUrl?: string;
  signal?: AbortSignal;
  /** Optional custom fetch implementation for unit testing */
  fetchFn?: typeof fetch;
  /** Optional custom DNS resolver for unit testing */
  dnsResolver?: (hostname: string) => Promise<Array<{ address: string; family: number }>>;
}

export function interpolateTemplate(
  raw: string,
  variables: Record<string, string> = {},
  baseUrl = ''
): string {
  let result = raw;
  if (baseUrl && result.startsWith('/')) {
    result = `${baseUrl.replace(/\/+$/, '')}${result}`;
  }
  return result.replace(/\{\{([A-Za-z0-9_.-]+)\}\}/g, (match, key) => {
    if (key === 'BASE_URL' && baseUrl) return baseUrl.replace(/\/+$/, '');
    return Object.prototype.hasOwnProperty.call(variables, key) ? variables[key] : match;
  });
}

export function buildFinalUrl(
  rawUrl: string,
  queryParams: KeyValueItem[] = [],
  envVariables: Record<string, string> = {},
  baseUrl = ''
): string {
  const interpolated = interpolateTemplate(rawUrl.trim(), envVariables, baseUrl);
  const urlObj = new URL(interpolated);
  for (const qp of queryParams) {
    if (qp.enabled && qp.key.trim()) {
      urlObj.searchParams.append(
        qp.key.trim(),
        interpolateTemplate(qp.value, envVariables, baseUrl)
      );
    }
  }
  return urlObj.toString();
}

async function readStreamWithLimit(
  response: Response,
  maxBytes: number
): Promise<{ bodyText: string; byteLength: number; truncated: boolean }> {
  if (!response.body) {
    return { bodyText: '', byteLength: 0, truncated: false };
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  let truncated = false;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        if (totalBytes + value.byteLength > maxBytes) {
          const remaining = Math.max(0, maxBytes - totalBytes);
          if (remaining > 0) {
            chunks.push(value.subarray(0, remaining));
            totalBytes += remaining;
          }
          truncated = true;
          await reader.cancel('Response exceeded configured max size limit');
          break;
        }
        chunks.push(value);
        totalBytes += value.byteLength;
      }
    }
  } finally {
    reader.releaseLock();
  }

  const combined = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }

  const decoder = new TextDecoder('utf-8', { fatal: false });
  let bodyText = decoder.decode(combined);
  if (truncated) {
    bodyText += `\n\n[Truncated: response exceeded ${maxBytes} bytes limit]`;
  }
  return { bodyText, byteLength: totalBytes, truncated };
}

export async function executeHttpRequest(
  input: ExecuteHttpRequestInput
): Promise<ExecutionOutput> {
  const executionId = crypto.randomUUID();
  const executedAt = new Date().toISOString();
  const timeoutMs = Math.min(
    Math.max(input.timeoutMs ?? ENGINE_LIMITS.DEFAULT_TIMEOUT_MS, ENGINE_LIMITS.MIN_TIMEOUT_MS),
    ENGINE_LIMITS.MAX_TIMEOUT_MS
  );
  const maxResponseBytes = Math.min(
    Math.max(input.maxResponseBytes ?? ENGINE_LIMITS.DEFAULT_RESPONSE_BYTES, ENGINE_LIMITS.MIN_RESPONSE_BYTES),
    ENGINE_LIMITS.MAX_RESPONSE_BYTES
  );
  const policy: SsrfPolicyOptions = input.ssrfPolicy ?? { blockPrivateNetworks: true, approvedHosts: [] };
  const fetchImpl = input.fetchFn ?? fetch;

  let currentUrl: string;
  try {
    currentUrl = buildFinalUrl(input.url, input.queryParams ?? [], input.envVariables ?? {}, input.baseUrl ?? '');
  } catch (err) {
    return {
      executionId,
      requestName: input.requestName,
      method: input.method,
      url: input.url,
      finalUrl: input.url,
      statusCode: null,
      latencyMs: 0,
      responseSizeBytes: 0,
      responseHeaders: {},
      responseBody: '',
      errorMessage: `Malformed URL: ${err instanceof Error ? err.message : String(err)}`,
      success: false,
      executedAt,
    };
  }

  const headersObj: Record<string, string> = {};
  for (const h of input.headers ?? []) {
    if (h.enabled && h.key.trim()) {
      headersObj[h.key.trim()] = interpolateTemplate(h.value, input.envVariables ?? {}, input.baseUrl ?? '');
    }
  }
  if (!Object.keys(headersObj).some((k) => k.toLowerCase() === 'user-agent')) {
    headersObj['User-Agent'] = 'TRAFFICLAB-Runner/1.0';
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(new Error(`Request timed out after ${timeoutMs}ms`)), timeoutMs);
  const onParentAbort = () => controller.abort(input.signal?.reason ?? new Error('Aborted by user'));
  if (input.signal) {
    if (input.signal.aborted) {
      clearTimeout(timeoutId);
      return {
        executionId,
        requestName: input.requestName,
        method: input.method,
        url: currentUrl,
        finalUrl: currentUrl,
        statusCode: null,
        latencyMs: 0,
        responseSizeBytes: 0,
        responseHeaders: {},
        responseBody: '',
        errorMessage: 'Execution cancelled before dispatch',
        success: false,
        executedAt,
      };
    }
    input.signal.addEventListener('abort', onParentAbort, { once: true });
  }

  const start = performance.now();
  try {
    let targetUrl = currentUrl;
    let currentMethod: string = input.method;
    let currentBody: string | undefined =
      input.method !== 'GET' && input.body ? interpolateTemplate(input.body, input.envVariables ?? {}, input.baseUrl ?? '') : undefined;

    for (let redirectCount = 0; redirectCount <= ENGINE_LIMITS.MAX_REDIRECTS; redirectCount++) {
      await validateTargetUrl(targetUrl, policy, input.dnsResolver);

      const response = await fetchImpl(targetUrl, {
        method: currentMethod,
        headers: headersObj,
        body: currentBody,
        redirect: 'manual',
        signal: controller.signal,
      });

      // Handle 3xx redirects manually with full SSRF validation on every hop
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (location) {
          if (redirectCount === ENGINE_LIMITS.MAX_REDIRECTS) {
            throw new Error(`Exceeded maximum redirect depth (${ENGINE_LIMITS.MAX_REDIRECTS})`);
          }
          const nextUrl = new URL(location, targetUrl).toString();
          await validateTargetUrl(nextUrl, policy, input.dnsResolver);
          targetUrl = nextUrl;
          if (response.status === 301 || response.status === 302 || response.status === 303) {
            currentMethod = 'GET';
            currentBody = undefined;
          }
          continue;
        }
      }

      const { bodyText, byteLength } = await readStreamWithLimit(response, maxResponseBytes);
      const latencyMs = Number((performance.now() - start).toFixed(2));
      const rawRespHeaders: Record<string, string> = {};
      response.headers.forEach((value, key) => {
        rawRespHeaders[key] = value;
      });

      const responseHeaders = redactHeaders(rawRespHeaders, input.redactSecrets ?? true);
      const success = response.status >= 200 && response.status < 400;

      return {
        executionId,
        requestName: input.requestName,
        method: input.method,
        url: currentUrl,
        finalUrl: targetUrl,
        statusCode: response.status,
        latencyMs,
        responseSizeBytes: byteLength,
        responseHeaders,
        responseBody: bodyText,
        errorMessage: success ? null : `HTTP ${response.status} ${response.statusText || ''}`.trim(),
        success,
        executedAt,
      };
    }

    throw new Error('Redirect loop terminated unexpectedly');
  } catch (err) {
    const latencyMs = Number((performance.now() - start).toFixed(2));
    const message =
      err instanceof SsrfProtectionError
        ? err.message
        : err instanceof Error
          ? err.name === 'AbortError'
            ? controller.signal.reason instanceof Error
              ? controller.signal.reason.message
              : `Request aborted or timed out (${timeoutMs}ms)`
            : err.message
          : String(err);

    return {
      executionId,
      requestName: input.requestName,
      method: input.method,
      url: currentUrl,
      finalUrl: currentUrl,
      statusCode: null,
      latencyMs,
      responseSizeBytes: 0,
      responseHeaders: {},
      responseBody: '',
      errorMessage: message,
      success: false,
      executedAt,
    };
  } finally {
    clearTimeout(timeoutId);
    if (input.signal) {
      input.signal.removeEventListener('abort', onParentAbort);
    }
  }
}
