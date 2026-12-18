import PDFDocument from 'pdfkit';
import { ExecutionRecord, TestRun } from '../core/types.js';
import { computeLatencyMetrics } from '../engines/metrics_engine.js';

export interface GeneratedReportPayload {
  generatedAt: string;
  testRun: {
    id: string;
    name: string;
    runType: string;
    targetEndpoint: string;
    status: string;
    isDemo: boolean;
    startedAt: string;
    endedAt: string | null;
    configuration: Record<string, unknown>;
  };
  summary: {
    totalRequests: number;
    completedRequests: number;
    successCount: number;
    failureCount: number;
    errorRatePercent: number;
    avgLatencyMs: number;
    minLatencyMs: number;
    maxLatencyMs: number;
    p50LatencyMs: number;
    p95LatencyMs: number;
    p99LatencyMs: number;
    rps: number;
    throughputBytesPerSec: number;
  };
  endpointBreakdown: Array<{
    method: string;
    url: string;
    requests: number;
    successCount: number;
    failureCount: number;
    avgLatencyMs: number;
    p95LatencyMs: number;
  }>;
  errorSummary: Array<{
    errorMessage: string;
    statusCode: number | null;
    count: number;
  }>;
  observations: string[];
}

export function buildReportData(run: TestRun, executions: ExecutionRecord[]): GeneratedReportPayload {
  const durationMs =
    run.ended_at && run.started_at
      ? Math.max(new Date(run.ended_at).getTime() - new Date(run.started_at).getTime(), 100)
      : 1000;

  const metrics = computeLatencyMetrics(
    executions.map((e) => ({
      latencyMs: e.latency_ms,
      success: e.success === 1,
      responseSizeBytes: e.response_size_bytes,
    })),
    durationMs
  );

  // Endpoint breakdown
  const epMap = new Map<string, ExecutionRecord[]>();
  for (const ex of executions) {
    const k = `${ex.method} ${ex.url}`;
    const list = epMap.get(k) ?? [];
    list.push(ex);
    epMap.set(k, list);
  }

  const endpointBreakdown = Array.from(epMap.entries()).map(([k, rows]) => {
    const spaceIdx = k.indexOf(' ');
    const m = computeLatencyMetrics(
      rows.map((r) => ({
        latencyMs: r.latency_ms,
        success: r.success === 1,
        responseSizeBytes: r.response_size_bytes,
      })),
      durationMs
    );
    return {
      method: k.slice(0, spaceIdx),
      url: k.slice(spaceIdx + 1),
      requests: rows.length,
      successCount: m.successCount,
      failureCount: m.failureCount,
      avgLatencyMs: m.avgMs,
      p95LatencyMs: m.p95Ms,
    };
  });

  // Error summary
  const errMap = new Map<string, { errorMessage: string; statusCode: number | null; count: number }>();
  for (const ex of executions) {
    if (ex.success === 0) {
      const msg = ex.error_message || `HTTP ${ex.status_code ?? 'Error'}`;
      const k = `${ex.status_code ?? 'null'}::${msg}`;
      const cur = errMap.get(k) ?? { errorMessage: msg, statusCode: ex.status_code, count: 0 };
      cur.count += 1;
      errMap.set(k, cur);
    }
  }
  const errorSummary = Array.from(errMap.values()).sort((a, b) => b.count - a.count);

  // Data-driven performance observations
  const observations: string[] = [];
  if (run.is_demo === 1) {
    observations.push('This report was generated from labeled Simulated Demo Mode records.');
  }
  if (metrics.count === 0) {
    observations.push('No individual execution records were captured for this run.');
  } else {
    if (metrics.errorRate > 5) {
      observations.push(
        `Elevated error rate detected (${metrics.errorRate}%). Investigate top failing status codes in the Error Summary.`
      );
    } else if (metrics.errorRate === 0) {
      observations.push('Zero errors observed across all executed requests (100% pass rate).');
    }
    if (metrics.p95Ms > metrics.avgMs * 2 && metrics.p95Ms > 100) {
      observations.push(
        `Tail latency spread is significant: P95 (${metrics.p95Ms}ms) is more than 2x the average (${metrics.avgMs}ms), indicating intermittent slow responses.`
      );
    } else {
      observations.push(
        `Latency distribution is consistent with P50 at ${metrics.p50Ms}ms and P95 at ${metrics.p95Ms}ms.`
      );
    }
  }

  let parsedConfig: Record<string, unknown> = {};
  try {
    parsedConfig = JSON.parse(run.config_json);
  } catch {
    parsedConfig = {};
  }

  return {
    generatedAt: new Date().toISOString(),
    testRun: {
      id: run.id,
      name: run.name,
      runType: run.run_type,
      targetEndpoint: run.target_endpoint,
      status: run.status,
      isDemo: run.is_demo === 1,
      startedAt: run.started_at,
      endedAt: run.ended_at,
      configuration: parsedConfig,
    },
    summary: {
      totalRequests: run.total_requests,
      completedRequests: executions.length || run.completed_requests,
      successCount: executions.length ? metrics.successCount : run.success_count,
      failureCount: executions.length ? metrics.failureCount : run.failure_count,
      errorRatePercent: metrics.errorRate,
      avgLatencyMs: executions.length ? metrics.avgMs : run.avg_latency_ms,
      minLatencyMs: metrics.minMs,
      maxLatencyMs: metrics.maxMs,
      p50LatencyMs: executions.length ? metrics.p50Ms : run.p50_latency_ms,
      p95LatencyMs: executions.length ? metrics.p95Ms : run.p95_latency_ms,
      p99LatencyMs: executions.length ? metrics.p99Ms : run.p99_latency_ms,
      rps: run.rps || metrics.rps,
      throughputBytesPerSec: run.throughput_bps || metrics.throughputBytesPerSec,
    },
    endpointBreakdown,
    errorSummary,
    observations,
  };
}

function escapeCsvCell(val: unknown): string {
  const s = String(val ?? '');
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function generateCsvReport(run: TestRun, executions: ExecutionRecord[]): string {
  const report = buildReportData(run, executions);
  const lines: string[] = [];

  lines.push('# TRAFFICLAB TEST REPORT');
  lines.push(`Test Name,${escapeCsvCell(report.testRun.name)}`);
  lines.push(`Test ID,${escapeCsvCell(report.testRun.id)}`);
  lines.push(`Type,${escapeCsvCell(report.testRun.runType)}`);
  lines.push(`Status,${escapeCsvCell(report.testRun.status)}`);
  lines.push(`Simulated Demo,${report.testRun.isDemo ? 'YES' : 'NO'}`);
  lines.push(`Started At,${escapeCsvCell(report.testRun.startedAt)}`);
  lines.push(`Ended At,${escapeCsvCell(report.testRun.endedAt ?? '')}`);
  lines.push(`Completed Requests,${report.summary.completedRequests}`);
  lines.push(`Success Count,${report.summary.successCount}`);
  lines.push(`Failure Count,${report.summary.failureCount}`);
  lines.push(`Error Rate %,${report.summary.errorRatePercent}`);
  lines.push(`Avg Latency ms,${report.summary.avgLatencyMs}`);
  lines.push(`P50 Latency ms,${report.summary.p50LatencyMs}`);
  lines.push(`P95 Latency ms,${report.summary.p95LatencyMs}`);
  lines.push(`P99 Latency ms,${report.summary.p99LatencyMs}`);
  lines.push(`Requests/sec,${report.summary.rps}`);
  lines.push('');
  lines.push('execution_id,request_name,method,url,status_code,success,latency_ms,response_size_bytes,error_message,executed_at');

  for (const ex of executions) {
    lines.push(
      [
        ex.id,
        ex.request_name,
        ex.method,
        ex.url,
        ex.status_code ?? '',
        ex.success === 1 ? 'true' : 'false',
        ex.latency_ms,
        ex.response_size_bytes,
        ex.error_message ?? '',
        ex.executed_at,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  return lines.join('\n');
}

export async function generatePdfReport(run: TestRun, executions: ExecutionRecord[]): Promise<Buffer> {
  const report = buildReportData(run, executions);

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 48, size: 'A4' });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    // Header
    doc.fontSize(18).fillColor('#0F172A').text('TRAFFICLAB Performance Report');
    doc.moveDown(0.3);
    doc
      .fontSize(10)
      .fillColor('#475569')
      .text(`Run: ${report.testRun.name} (${report.testRun.runType.toUpperCase()})`);
    doc.text(`Run ID: ${report.testRun.id}`);
    doc.text(`Target: ${report.testRun.targetEndpoint}`);
    doc.text(`Generated: ${report.generatedAt}`);
    if (report.testRun.isDemo) {
      doc.fillColor('#B45309').text('MODE: SIMULATED DEMO DATA');
    }

    doc.moveDown(1);
    doc.fontSize(13).fillColor('#0F172A').text('1. Execution Summary');
    doc.moveDown(0.4);
    doc.fontSize(10).fillColor('#1E293B');
    const s = report.summary;
    doc.text(`Status: ${report.testRun.status.toUpperCase()}    |    Completed: ${s.completedRequests} / ${s.totalRequests}`);
    doc.text(`Successes: ${s.successCount}    |    Failures: ${s.failureCount}    |    Error Rate: ${s.errorRatePercent}%`);
    doc.text(`Throughput: ${s.rps} req/s (${Math.round(s.throughputBytesPerSec)} B/s)`);

    doc.moveDown(1);
    doc.fontSize(13).fillColor('#0F172A').text('2. Latency Metrics');
    doc.moveDown(0.4);
    doc.fontSize(10).fillColor('#1E293B');
    doc.text(`Average: ${s.avgLatencyMs} ms    |    Min: ${s.minLatencyMs} ms    |    Max: ${s.maxLatencyMs} ms`);
    doc.text(`P50: ${s.p50LatencyMs} ms    |    P95: ${s.p95LatencyMs} ms    |    P99: ${s.p99LatencyMs} ms`);

    doc.moveDown(1);
    doc.fontSize(13).fillColor('#0F172A').text('3. Endpoint Breakdown');
    doc.moveDown(0.4);
    doc.fontSize(9.5).fillColor('#1E293B');
    if (report.endpointBreakdown.length === 0) {
      doc.text('No endpoint execution details recorded.');
    } else {
      for (const ep of report.endpointBreakdown.slice(0, 20)) {
        doc.text(
          `${ep.method} ${ep.url} — ${ep.requests} reqs | OK: ${ep.successCount} | Fail: ${ep.failureCount} | Avg: ${ep.avgLatencyMs}ms | P95: ${ep.p95LatencyMs}ms`
        );
      }
    }

    doc.moveDown(1);
    doc.fontSize(13).fillColor('#0F172A').text('4. Error Summary');
    doc.moveDown(0.4);
    doc.fontSize(9.5).fillColor('#1E293B');
    if (report.errorSummary.length === 0) {
      doc.text('No errors recorded during this test run.');
    } else {
      for (const err of report.errorSummary.slice(0, 15)) {
        doc.text(`[${err.count}x] Status ${err.statusCode ?? 'ERR'}: ${err.errorMessage}`);
      }
    }

    doc.moveDown(1);
    doc.fontSize(13).fillColor('#0F172A').text('5. Performance Observations');
    doc.moveDown(0.4);
    doc.fontSize(10).fillColor('#1E293B');
    for (const obs of report.observations) {
      doc.text(`- ${obs}`);
    }

    doc.moveDown(1);
    doc.fontSize(13).fillColor('#0F172A').text('6. Test Configuration');
    doc.moveDown(0.4);
    doc.fontSize(9).fillColor('#334155').text(JSON.stringify(report.testRun.configuration, null, 2));

    doc.end();
  });
}
