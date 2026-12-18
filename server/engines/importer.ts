import { HttpMethod, KeyValueItem } from '../core/types.js';
import { stripCapturedSecrets } from '../security/ssrf.js';

export interface ParsedImportedRequest {
  name: string;
  method: HttpMethod;
  url: string;
  headers: KeyValueItem[];
  queryParams: KeyValueItem[];
  body: string;
  timeoutMs: number;
  secretsStripped: number;
}

export interface ImportParseResult {
  format: 'har' | 'json' | 'csv';
  requests: ParsedImportedRequest[];
  warnings: string[];
  totalParsed: number;
  secretsStripped: number;
}

const VALID_METHODS = new Set<HttpMethod>(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);

function normalizeMethod(raw: string | undefined): HttpMethod | null {
  if (!raw) return null;
  const upper = raw.trim().toUpperCase();
  if (VALID_METHODS.has(upper as HttpMethod)) {
    return upper as HttpMethod;
  }
  return null;
}

function validateImportUrl(rawUrl: string): string | null {
  try {
    const u = new URL(rawUrl.trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') {
      return null;
    }
    return u.toString();
  } catch {
    return null;
  }
}

function extractQueryParamsFromUrl(rawUrl: string): { cleanUrl: string; queryParams: KeyValueItem[] } {
  const u = new URL(rawUrl);
  const queryParams: KeyValueItem[] = [];
  u.searchParams.forEach((value, key) => {
    queryParams.push({ key, value, enabled: true });
  });
  u.search = '';
  return { cleanUrl: u.toString(), queryParams };
}

function parseHar(content: string): ImportParseResult {
  const warnings: string[] = [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw new Error('Invalid HAR file: content is not valid JSON.');
  }

  const harObj = parsed as { log?: { entries?: Array<Record<string, unknown>> } };
  const entries = harObj?.log?.entries;
  if (!Array.isArray(entries)) {
    throw new Error('Invalid HAR structure: missing log.entries array.');
  }

  const requests: ParsedImportedRequest[] = [];
  let totalSecretsStripped = 0;

  entries.forEach((entry, idx) => {
    const req = entry.request as Record<string, unknown> | undefined;
    if (!req) {
      warnings.push(`Entry #${idx + 1}: missing request object.`);
      return;
    }
    const method = normalizeMethod(String(req.method ?? ''));
    if (!method) {
      warnings.push(`Entry #${idx + 1}: unsupported HTTP method "${String(req.method)}".`);
      return;
    }
    const validatedUrl = validateImportUrl(String(req.url ?? ''));
    if (!validatedUrl) {
      warnings.push(`Entry #${idx + 1}: invalid or non-HTTP(S) URL "${String(req.url)}".`);
      return;
    }

    const { cleanUrl, queryParams } = extractQueryParamsFromUrl(validatedUrl);
    const rawHeaders = Array.isArray(req.headers)
      ? req.headers.map((h: Record<string, unknown>) => ({
          key: String(h.name ?? h.key ?? ''),
          value: String(h.value ?? ''),
          enabled: true,
        }))
      : [];

    // Filter out HTTP/2 pseudo-headers and strip captured auth secrets
    const filteredHeaders = rawHeaders.filter((h) => h.key && !h.key.startsWith(':'));
    const { cleaned, strippedCount } = stripCapturedSecrets(filteredHeaders);
    totalSecretsStripped += strippedCount;

    const postData = req.postData as { text?: string } | undefined;
    const body = typeof postData?.text === 'string' ? postData.text : '';
    const urlPath = new URL(validatedUrl).pathname || '/';

    requests.push({
      name: `${method} ${urlPath}`,
      method,
      url: cleanUrl,
      headers: cleaned,
      queryParams,
      body,
      timeoutMs: 10000,
      secretsStripped: strippedCount,
    });
  });

  return {
    format: 'har',
    requests,
    warnings,
    totalParsed: entries.length,
    secretsStripped: totalSecretsStripped,
  };
}

function parseJsonCollection(content: string): ImportParseResult {
  const warnings: string[] = [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw new Error('Invalid JSON file: failed to parse JSON.');
  }

  let items: Array<Record<string, unknown>> = [];
  if (Array.isArray(parsed)) {
    items = parsed as Array<Record<string, unknown>>;
  } else if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj.requests)) {
      items = obj.requests as Array<Record<string, unknown>>;
    } else if (Array.isArray(obj.item)) {
      // Postman v2.1 simplified support
      const flattenPostman = (list: Array<Record<string, unknown>>): Array<Record<string, unknown>> => {
        const out: Array<Record<string, unknown>> = [];
        for (const node of list) {
          if (Array.isArray(node.item)) {
            out.push(...flattenPostman(node.item as Array<Record<string, unknown>>));
          } else if (node.request && typeof node.request === 'object') {
            const pr = node.request as Record<string, unknown>;
            const rawUrl =
              typeof pr.url === 'string'
                ? pr.url
                : typeof (pr.url as Record<string, unknown>)?.raw === 'string'
                  ? String((pr.url as Record<string, unknown>).raw)
                  : '';
            const rawBody =
              typeof (pr.body as Record<string, unknown>)?.raw === 'string'
                ? String((pr.body as Record<string, unknown>).raw)
                : '';
            out.push({
              name: node.name,
              method: pr.method,
              url: rawUrl,
              headers: pr.header ?? [],
              body: rawBody,
            });
          }
        }
        return out;
      };
      items = flattenPostman(obj.item as Array<Record<string, unknown>>);
    } else {
      throw new Error('JSON must be an array of requests, { "requests": [...] }, or a Postman collection.');
    }
  } else {
    throw new Error('JSON root must be an array or object.');
  }

  const requests: ParsedImportedRequest[] = [];
  let totalSecretsStripped = 0;

  items.forEach((item, idx) => {
    const method = normalizeMethod(String(item.method ?? 'GET'));
    if (!method) {
      warnings.push(`Row #${idx + 1}: unsupported method "${String(item.method)}".`);
      return;
    }
    const validatedUrl = validateImportUrl(String(item.url ?? ''));
    if (!validatedUrl) {
      warnings.push(`Row #${idx + 1}: invalid or non-HTTP(S) URL "${String(item.url)}".`);
      return;
    }

    const { cleanUrl, queryParams: urlParams } = extractQueryParamsFromUrl(validatedUrl);
    const extraParams: KeyValueItem[] = Array.isArray(item.queryParams ?? item.query_params)
      ? ((item.queryParams ?? item.query_params) as Array<Record<string, unknown>>).map((q) => ({
          key: String(q.key ?? ''),
          value: String(q.value ?? ''),
          enabled: q.enabled !== false,
        }))
      : [];

    let rawHeaders: KeyValueItem[] = [];
    if (Array.isArray(item.headers)) {
      rawHeaders = item.headers.map((h: Record<string, unknown>) => ({
        key: String(h.key ?? h.name ?? ''),
        value: String(h.value ?? ''),
        enabled: h.enabled !== false,
      }));
    } else if (item.headers && typeof item.headers === 'object') {
      rawHeaders = Object.entries(item.headers as Record<string, unknown>).map(([k, v]) => ({
        key: k,
        value: String(v ?? ''),
        enabled: true,
      }));
    }

    const { cleaned, strippedCount } = stripCapturedSecrets(rawHeaders);
    totalSecretsStripped += strippedCount;

    const body =
      typeof item.body === 'string'
        ? item.body
        : item.body && typeof item.body === 'object'
          ? JSON.stringify(item.body, null, 2)
          : '';

    const timeoutMs = Number(item.timeoutMs ?? item.timeout_ms ?? 10000);
    const urlPath = new URL(validatedUrl).pathname || '/';

    requests.push({
      name: typeof item.name === 'string' && item.name.trim() ? item.name.trim() : `${method} ${urlPath}`,
      method,
      url: cleanUrl,
      headers: cleaned,
      queryParams: [...urlParams, ...extraParams],
      body,
      timeoutMs: Number.isFinite(timeoutMs) && timeoutMs >= 500 ? Math.min(timeoutMs, 30000) : 10000,
      secretsStripped: strippedCount,
    });
  });

  return {
    format: 'json',
    requests,
    warnings,
    totalParsed: items.length,
    secretsStripped: totalSecretsStripped,
  };
}

function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(field);
        field = '';
      } else if (ch === '\r' && next === '\n') {
        row.push(field);
        rows.push(row);
        row = [];
        field = '';
        i++;
      } else if (ch === '\n' || ch === '\r') {
        row.push(field);
        rows.push(row);
        row = [];
        field = '';
      } else {
        field += ch;
      }
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((cell) => cell.trim() !== ''));
}

function parseCsvDataset(content: string): ImportParseResult {
  const warnings: string[] = [];
  const rows = parseCsvRows(content);
  if (rows.length < 2) {
    throw new Error('CSV must contain a header row and at least one data row.');
  }

  const headers = rows[0].map((h) => h.trim().toLowerCase());
  const urlCol = headers.indexOf('url');
  if (urlCol === -1) {
    throw new Error('CSV header must include a "url" column.');
  }
  const nameCol = headers.indexOf('name');
  const methodCol = headers.indexOf('method');
  const headersCol = headers.indexOf('headers');
  const bodyCol = headers.indexOf('body');
  const timeoutCol = headers.indexOf('timeout_ms');

  const requests: ParsedImportedRequest[] = [];
  let totalSecretsStripped = 0;

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    const rawUrl = r[urlCol] ?? '';
    const validatedUrl = validateImportUrl(rawUrl);
    if (!validatedUrl) {
      warnings.push(`CSV row #${i + 1}: invalid or non-HTTP(S) URL "${rawUrl}".`);
      continue;
    }

    const method = normalizeMethod(methodCol >= 0 ? r[methodCol] : 'GET');
    if (!method) {
      warnings.push(`CSV row #${i + 1}: unsupported HTTP method "${r[methodCol]}".`);
      continue;
    }

    const { cleanUrl, queryParams } = extractQueryParamsFromUrl(validatedUrl);
    let parsedHeaders: KeyValueItem[] = [];
    if (headersCol >= 0 && r[headersCol]?.trim()) {
      try {
        const hObj = JSON.parse(r[headersCol]);
        if (hObj && typeof hObj === 'object' && !Array.isArray(hObj)) {
          parsedHeaders = Object.entries(hObj as Record<string, unknown>).map(([k, v]) => ({
            key: k,
            value: String(v ?? ''),
            enabled: true,
          }));
        }
      } catch {
        warnings.push(`CSV row #${i + 1}: could not parse JSON headers column; ignored.`);
      }
    }

    const { cleaned, strippedCount } = stripCapturedSecrets(parsedHeaders);
    totalSecretsStripped += strippedCount;

    const timeoutVal = timeoutCol >= 0 ? Number(r[timeoutCol]) : 10000;
    const urlPath = new URL(validatedUrl).pathname || '/';

    requests.push({
      name: nameCol >= 0 && r[nameCol]?.trim() ? r[nameCol].trim() : `${method} ${urlPath}`,
      method,
      url: cleanUrl,
      headers: cleaned,
      queryParams,
      body: bodyCol >= 0 ? r[bodyCol] ?? '' : '',
      timeoutMs: Number.isFinite(timeoutVal) && timeoutVal >= 500 ? Math.min(timeoutVal, 30000) : 10000,
      secretsStripped: strippedCount,
    });
  }

  return {
    format: 'csv',
    requests,
    warnings,
    totalParsed: rows.length - 1,
    secretsStripped: totalSecretsStripped,
  };
}

export function parseImportPayload(
  filename: string,
  content: string,
  explicitFormat?: 'har' | 'json' | 'csv'
): ImportParseResult {
  if (!content || !content.trim()) {
    throw new Error('Import file content cannot be empty.');
  }

  const lowerName = filename.toLowerCase();
  const format =
    explicitFormat ??
    (lowerName.endsWith('.har')
      ? 'har'
      : lowerName.endsWith('.csv')
        ? 'csv'
        : 'json');

  if (format === 'har') return parseHar(content);
  if (format === 'csv') return parseCsvDataset(content);
  return parseJsonCollection(content);
}
