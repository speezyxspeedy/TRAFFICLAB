import { LatencyMetrics } from '../core/types.js';

export function calculatePercentile(sortedValues: number[], percentile: number): number {
  if (sortedValues.length === 0) return 0;
  if (sortedValues.length === 1) return Number(sortedValues[0].toFixed(2));
  const rank = (percentile / 100) * (sortedValues.length - 1);
  const lowerIdx = Math.floor(rank);
  const upperIdx = Math.ceil(rank);
  if (lowerIdx === upperIdx) {
    return Number(sortedValues[lowerIdx].toFixed(2));
  }
  const weight = rank - lowerIdx;
  const interpolated = sortedValues[lowerIdx] * (1 - weight) + sortedValues[upperIdx] * weight;
  return Number(interpolated.toFixed(2));
}

export interface ExecutionSample {
  latencyMs: number;
  success: boolean;
  responseSizeBytes: number;
}

export function computeLatencyMetrics(
  samples: ExecutionSample[],
  elapsedMs: number
): LatencyMetrics {
  const count = samples.length;
  if (count === 0) {
    return {
      count: 0,
      successCount: 0,
      failureCount: 0,
      errorRate: 0,
      avgMs: 0,
      minMs: 0,
      maxMs: 0,
      p50Ms: 0,
      p95Ms: 0,
      p99Ms: 0,
      rps: 0,
      throughputBytesPerSec: 0,
      totalBytes: 0,
    };
  }

  let successCount = 0;
  let failureCount = 0;
  let totalLatency = 0;
  let totalBytes = 0;
  const latencies: number[] = [];

  for (const s of samples) {
    if (s.success) successCount += 1;
    else failureCount += 1;
    totalLatency += s.latencyMs;
    totalBytes += s.responseSizeBytes;
    latencies.push(s.latencyMs);
  }

  latencies.sort((a, b) => a - b);

  const elapsedSec = Math.max(elapsedMs / 1000, 0.001);
  return {
    count,
    successCount,
    failureCount,
    errorRate: Number(((failureCount / count) * 100).toFixed(2)),
    avgMs: Number((totalLatency / count).toFixed(2)),
    minMs: Number(latencies[0].toFixed(2)),
    maxMs: Number(latencies[latencies.length - 1].toFixed(2)),
    p50Ms: calculatePercentile(latencies, 50),
    p95Ms: calculatePercentile(latencies, 95),
    p99Ms: calculatePercentile(latencies, 99),
    rps: Number((count / elapsedSec).toFixed(2)),
    throughputBytesPerSec: Number((totalBytes / elapsedSec).toFixed(2)),
    totalBytes,
  };
}
