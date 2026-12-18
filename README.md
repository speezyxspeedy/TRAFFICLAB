# TRAFFICLAB — API Traffic Replay & Performance Testing Platform

TRAFFICLAB is a full-stack developer observability and API testing platform for importing HTTP request collections, replaying authorized API traffic, running bounded concurrent load tests, comparing JSON responses, analyzing endpoint percentiles, and exporting structured test reports.

---

## Architecture

### Runtime & Stack
- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, React Router, Recharts, Lucide React
- **Backend**: Node.js 22 (TypeScript via `tsx`), Express, `ws` WebSocket server, Zod validation, PDFKit
- **Database**: Embedded SQLite (`node:sqlite` `DatabaseSync`) with WAL mode and foreign keys stored at `data/trafficlab.db`
- **Real-Time Telemetry**: WebSocket stream on `/ws` pushing `test:started`, `test:progress`, `request:completed`, `request:failed`, `test:status`, and `test:completed` events

> **Runtime Adaptation Note**: The container environment provides Node.js 22 without Python `pip` / FastAPI packages installed. To ensure 100% genuine, reliable local execution and WebSocket/SQLite persistence on port 3000 without stubs, the backend engines (`http_executor`, `replay_engine`, `load_test_engine`, `metrics_engine`, `importer`, `diff_engine`, `report_generator`, `ssrf`) are implemented in modular TypeScript running on Express + `node:sqlite` alongside Vite.

### Directory Layout
```text
server.ts                     # HTTP server, Express API, Vite dev middleware, WebSocket attach
server/
  api/router.ts               # REST endpoints with Zod schema validation
  core/config.ts              # Hard safety limits (concurrency, RPS, timeout, response bytes)
  core/types.ts               # Shared backend domain types
  database/db.ts              # SQLite WAL schema initialization & starter seed
  database/repository.ts      # Parameterized SQLite queries & analytics aggregations
  engines/
    http_executor.ts          # Async HTTP client with manual redirect SSRF validation & size caps
    importer.ts               # HAR 1.2, JSON/Postman, and CSV parsers + secret stripping
    metrics_engine.ts         # P50, P95, P99, avg, min, max, RPS, throughput, error rate
    replay_engine.ts          # Cancellable/pausable replay engine with explicit auth override
    load_test_engine.ts       # Controlled load tester with ramp-up & hard concurrency/RPS caps
    diff_engine.ts            # Deep JSON structural diff & header diff
  reports/report_generator.ts # JSON, CSV, and PDF (PDFKit) report generation
  security/ssrf.ts            # Scheme validation, DNS lookup IP checking, private/metadata blocking
  services/demo_service.ts    # Explicitly labeled Simulated Demo Mode seeder/cleaner
  websocket/ws_manager.ts     # WebSocket subscription & broadcast manager
src/
  components/                 # OnboardingModal, CommandSearchModal, TrafficImporterModal, etc.
  context/AppContext.tsx      # Workspace, environment, WebSocket, notifications, Demo Mode state
  hooks/useWebSocket.ts       # Auto-reconnecting WebSocket client hook
  layouts/DashboardLayout.tsx # Collapsible 9-section sidebar + top workspace/env/search bar
  pages/                      # Overview, RequestExplorer, TrafficReplay, LoadTesting, ResponseDiff, EndpointAnalytics, TestHistory, Reports, Settings
  services/api.ts             # Typed REST client
tests/
  backend/trafficlab.test.ts  # 9 automated integration/unit test suites
  frontend/format.test.ts     # Frontend formatting & helper unit tests
```

---

## Setup & Local Execution

1. **Install dependencies**
   ```bash
   npm install
   ```
2. **Start development server (backend + Vite + WebSocket on port 3000)**
   ```bash
   npm run dev
   ```
3. **Run automated tests**
   ```bash
   npm test
   ```
4. **Type-check and build for production**
   ```bash
   npm run lint
   npm run build
   npm start
   ```

---

## Screenshots Section

- **Overview Dashboard**: Real SQLite-backed request metrics, throughput bar charts, P95 latency trend area charts, HTTP status distribution, slowest endpoints, and recent failures.
- **Request Explorer & Traffic Importer**: Collection tree, params/headers/JSON body editors, live response viewer (Pretty JSON / Raw / Headers), and drag-and-drop HAR/JSON/CSV import modal with duplicate detection and secret stripping.
- **Traffic Replay & Load Testing**: Live WebSocket execution progress, Pause/Resume/Stop controls, hard safety cap banners, and real-time latency charts.
- **Response Diff, Endpoint Analytics, History & Reports**: Side-by-side structural JSON diff viewer, sortable endpoint quantile table, run history comparison, and JSON/CSV/PDF report exports.

---

## API Documentation

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Service health check |
| `GET` | `/api/limits` | Hard safety caps enforced by replay & load engines |
| `GET` / `POST` | `/api/workspaces` | List or create workspaces |
| `GET` / `POST` | `/api/environments` | List or create environments; `POST /api/environments/:id/activate` to switch |
| `GET` / `POST` / `DELETE` | `/api/collections` | Manage request collections |
| `GET` / `POST` / `PUT` / `DELETE` | `/api/requests` | Manage saved HTTP requests (`POST /api/requests/:id/duplicate` to clone) |
| `POST` | `/api/requests/execute` | Execute a single request through the SSRF-guarded HTTP engine |
| `POST` | `/api/imports/preview` | Validate HAR/JSON/CSV payload, detect duplicates, count stripped secrets |
| `POST` | `/api/imports/commit` | Commit parsed requests to SQLite and log import history |
| `POST` | `/api/replay/start` | Start async replay (`pause`, `resume`, `stop` via `/api/replay/:runId/:action`) |
| `POST` | `/api/load-test/start` | Start controlled load test (`pause`, `resume`, `stop` via `/api/load-test/:runId/:action`) |
| `GET` / `DELETE` | `/api/test-runs` | List or delete persisted test runs (`GET /api/test-runs/:id` for executions) |
| `POST` | `/api/diff` | Compare two `executionId` records across status, headers, latency, and JSON fields |
| `GET` | `/api/analytics/overview` | Database-derived overview KPIs and time series |
| `GET` | `/api/analytics/endpoints` | Per-endpoint P50/P95/P99 latency, error rate, and status breakdown |
| `GET` | `/api/reports/:runId?format=json\|csv\|pdf` | Export downloadable JSON, CSV, or PDF performance report |
| `GET` / `PUT` | `/api/settings/security` | Inspect or update SSRF guardrails, timeouts, response size limits, and allowlist |
| `POST` | `/api/demo/seed` / `/api/demo/clear` | Load or remove clearly labeled Simulated Demo Mode records |

### WebSocket Events (`/ws`)
| Event Type | Trigger |
| :--- | :--- |
| `connected` | Initial WebSocket handshake confirmation |
| `test:started` | Replay or load test run initialized |
| `test:progress` | Periodic live percentile, RPS, and completion snapshot |
| `request:completed` | Individual HTTP request succeeded (`2xx`/`3xx`) |
| `request:failed` | Individual HTTP request failed, timed out, or blocked by policy |
| `test:status` | Run state changed (`paused`, `running`, `stopped`) |
| `test:completed` | Final aggregated metrics and run completion persisted |

---

## Security & Operational Limitations

1. **SSRF & Network Safety**: All outbound requests validate URL schemes (`http:` / `https:` only), resolve DNS prior to connection, re-validate every manual redirect hop (up to 5 redirects), and block loopback (`127.0.0.0/8`, `::1`), RFC 1918 private subnets, CGNAT, and cloud metadata (`169.254.169.254`) by default.
2. **Credential Isolation**: Imported HAR/JSON/CSV files automatically strip captured `Authorization`, `Cookie`, `Set-Cookie`, and `X-API-Key` header values. Replays never auto-send captured credentials unless the operator explicitly provides them in the Replay configuration.
3. **Bounded Traffic Generation**: Load tests enforce server-side caps (`1,000` max requests, `25` max concurrency, `50` max req/s, `60s` max duration) and require authorized public endpoints.
4. **Demo Data Separation**: Simulated Demo Mode collections and test runs are tagged `is_demo = 1` in SQLite and clearly labeled `"Simulated"` in the UI and exported reports.
