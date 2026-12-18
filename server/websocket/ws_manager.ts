import { WebSocket, WebSocketServer } from 'ws';
import type { Server as HttpServer } from 'node:http';

export interface WsEventPayload {
  type:
    | 'connected'
    | 'test:started'
    | 'test:progress'
    | 'request:completed'
    | 'request:failed'
    | 'test:status'
    | 'test:completed';
  testRunId?: string;
  workspaceId?: string;
  timestamp: string;
  data: Record<string, unknown>;
}

export class WsManager {
  private wss: WebSocketServer | null = null;
  private clients = new Map<WebSocket, { subscriptions: Set<string> }>();

  attach(server: HttpServer): void {
    this.wss = new WebSocketServer({ server, path: '/ws' });

    this.wss.on('connection', (ws) => {
      this.clients.set(ws, { subscriptions: new Set(['*']) });

      this.sendToClient(ws, {
        type: 'connected',
        timestamp: new Date().toISOString(),
        data: { message: 'TRAFFICLAB live telemetry stream connected' },
      });

      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString()) as { action?: string; testRunId?: string };
          const meta = this.clients.get(ws);
          if (!meta) return;
          if (msg.action === 'subscribe' && msg.testRunId) {
            meta.subscriptions.add(msg.testRunId);
          } else if (msg.action === 'unsubscribe' && msg.testRunId) {
            meta.subscriptions.delete(msg.testRunId);
          }
        } catch {
          // Ignore malformed client messages
        }
      });

      ws.on('close', () => {
        this.clients.delete(ws);
      });

      ws.on('error', () => {
        this.clients.delete(ws);
      });
    });
  }

  private sendToClient(ws: WebSocket, payload: WsEventPayload): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }

  broadcast(payload: WsEventPayload): void {
    for (const [ws, meta] of this.clients.entries()) {
      if (ws.readyState !== WebSocket.OPEN) {
        this.clients.delete(ws);
        continue;
      }
      if (
        !payload.testRunId ||
        meta.subscriptions.has('*') ||
        meta.subscriptions.has(payload.testRunId)
      ) {
        this.sendToClient(ws, payload);
      }
    }
  }

  getClientCount(): number {
    return this.clients.size;
  }

  close(): void {
    for (const ws of this.clients.keys()) {
      ws.close();
    }
    this.clients.clear();
    this.wss?.close();
  }
}

export const wsManager = new WsManager();
