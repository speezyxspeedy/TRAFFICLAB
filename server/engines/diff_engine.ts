export interface JsonDiffEntry {
  path: string;
  type: 'added' | 'removed' | 'changed';
  leftValue: unknown;
  rightValue: unknown;
}

export interface HeaderDiffEntry {
  key: string;
  type: 'added' | 'removed' | 'changed' | 'unchanged';
  leftValue: string | null;
  rightValue: string | null;
}

export interface ResponseDiffResult {
  statusMatch: boolean;
  leftStatus: number | null;
  rightStatus: number | null;
  latencyDeltaMs: number;
  sizeDeltaBytes: number;
  headerDiffs: HeaderDiffEntry[];
  jsonComparable: boolean;
  jsonDiffs: JsonDiffEntry[];
  summary: {
    added: number;
    removed: number;
    changed: number;
  };
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function diffValues(left: unknown, right: unknown, path: string, out: JsonDiffEntry[]): void {
  if (Object.is(left, right)) return;

  if (isPlainObject(left) && isPlainObject(right)) {
    const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
    for (const key of Array.from(keys).sort()) {
      const nextPath = path ? `${path}.${key}` : key;
      const inLeft = Object.prototype.hasOwnProperty.call(left, key);
      const inRight = Object.prototype.hasOwnProperty.call(right, key);
      if (!inLeft && inRight) {
        out.push({ path: nextPath, type: 'added', leftValue: undefined, rightValue: right[key] });
      } else if (inLeft && !inRight) {
        out.push({ path: nextPath, type: 'removed', leftValue: left[key], rightValue: undefined });
      } else {
        diffValues(left[key], right[key], nextPath, out);
      }
    }
    return;
  }

  if (Array.isArray(left) && Array.isArray(right)) {
    const maxLen = Math.max(left.length, right.length);
    for (let i = 0; i < maxLen; i++) {
      const nextPath = `${path}[${i}]`;
      if (i >= left.length) {
        out.push({ path: nextPath, type: 'added', leftValue: undefined, rightValue: right[i] });
      } else if (i >= right.length) {
        out.push({ path: nextPath, type: 'removed', leftValue: left[i], rightValue: undefined });
      } else {
        diffValues(left[i], right[i], nextPath, out);
      }
    }
    return;
  }

  out.push({ path: path || '$', type: 'changed', leftValue: left, rightValue: right });
}

export interface DiffInputExecution {
  statusCode: number | null;
  latencyMs: number;
  responseSizeBytes: number;
  responseHeaders: Record<string, string>;
  responseBody: string;
}

export function compareResponses(
  left: DiffInputExecution,
  right: DiffInputExecution
): ResponseDiffResult {
  const leftHeadersNorm: Record<string, string> = {};
  for (const [k, v] of Object.entries(left.responseHeaders ?? {})) {
    leftHeadersNorm[k.toLowerCase()] = v;
  }
  const rightHeadersNorm: Record<string, string> = {};
  for (const [k, v] of Object.entries(right.responseHeaders ?? {})) {
    rightHeadersNorm[k.toLowerCase()] = v;
  }

  const allHeaderKeys = new Set([...Object.keys(leftHeadersNorm), ...Object.keys(rightHeadersNorm)]);
  const headerDiffs: HeaderDiffEntry[] = [];
  for (const key of Array.from(allHeaderKeys).sort()) {
    const lv = Object.prototype.hasOwnProperty.call(leftHeadersNorm, key) ? leftHeadersNorm[key] : null;
    const rv = Object.prototype.hasOwnProperty.call(rightHeadersNorm, key) ? rightHeadersNorm[key] : null;
    if (lv === null && rv !== null) {
      headerDiffs.push({ key, type: 'added', leftValue: null, rightValue: rv });
    } else if (lv !== null && rv === null) {
      headerDiffs.push({ key, type: 'removed', leftValue: lv, rightValue: null });
    } else if (lv !== rv) {
      headerDiffs.push({ key, type: 'changed', leftValue: lv, rightValue: rv });
    } else {
      headerDiffs.push({ key, type: 'unchanged', leftValue: lv, rightValue: rv });
    }
  }

  let jsonComparable = false;
  const jsonDiffs: JsonDiffEntry[] = [];
  try {
    const leftJson = JSON.parse(left.responseBody);
    const rightJson = JSON.parse(right.responseBody);
    jsonComparable = true;
    diffValues(leftJson, rightJson, '', jsonDiffs);
  } catch {
    jsonComparable = false;
  }

  const summary = {
    added: jsonDiffs.filter((d) => d.type === 'added').length,
    removed: jsonDiffs.filter((d) => d.type === 'removed').length,
    changed: jsonDiffs.filter((d) => d.type === 'changed').length,
  };

  return {
    statusMatch: left.statusCode === right.statusCode,
    leftStatus: left.statusCode,
    rightStatus: right.statusCode,
    latencyDeltaMs: Number((right.latencyMs - left.latencyMs).toFixed(2)),
    sizeDeltaBytes: right.responseSizeBytes - left.responseSizeBytes,
    headerDiffs,
    jsonComparable,
    jsonDiffs,
    summary,
  };
}
