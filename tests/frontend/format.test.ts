import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatBytes,
  formatLatency,
  getMethodColorClass,
  getStatusColorClass,
  tryPrettyJson,
} from '../../src/utils/format.js';

test('Frontend formatting utilities format bytes, latency, and JSON cleanly', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(2048), '2.0 KB');
  assert.equal(formatBytes(1048576), '1.00 MB');

  assert.equal(formatLatency(42.345), '42.3 ms');
  assert.equal(formatLatency(1540), '1.54 s');

  const valid = tryPrettyJson('{"a":1,"b":[2]}');
  assert.equal(valid.isJson, true);
  assert.ok(valid.formatted.includes('\n'));

  const invalid = tryPrettyJson('plain text');
  assert.equal(invalid.isJson, false);
  assert.equal(invalid.formatted, 'plain text');

  assert.equal(getMethodColorClass('GET'), 'text-emerald-400');
  assert.equal(getStatusColorClass(200), 'text-emerald-400');
  assert.equal(getStatusColorClass(503), 'text-rose-400');
});
