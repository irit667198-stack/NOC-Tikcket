import type { Response } from 'express';
import type { User } from '../src/shared/types.ts';

interface SseClient {
  id: string;
  res: Response;
  user: User | null;
  chatSessionId?: string;
}

const clients = new Map<string, SseClient>();

export function registerSseClient(
  id: string,
  res: Response,
  user: User | null,
  chatSessionId?: string
): void {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  clients.set(id, { id, res, user, chatSessionId });
  sendEvent(res, 'connected', { ok: true, time: new Date().toISOString() });

  const heartbeat = setInterval(() => {
    try {
      res.write(`: ping\n\n`);
    } catch {
      clearInterval(heartbeat);
      clients.delete(id);
    }
  }, 25_000);

  res.on('close', () => {
    clearInterval(heartbeat);
    clients.delete(id);
  });
}

function sendEvent(res: Response, event: string, data: unknown): void {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

export function broadcastSse(
  event: string,
  data: unknown,
  filter?: (client: SseClient) => boolean
): void {
  for (const [id, client] of clients.entries()) {
    if (filter && !filter(client)) continue;
    try {
      sendEvent(client.res, event, data);
    } catch {
      clients.delete(id);
    }
  }
}

export function broadcastToStaff(event: string, data: unknown): void {
  broadcastSse(event, data, (c) => Boolean(c.user && (c.user.role === 'admin' || c.user.role === 'technician')));
}

export function broadcastToTicketAudience(
  event: string,
  data: unknown,
  customerId: string | null
): void {
  broadcastSse(
    event,
    data,
    (c) =>
      Boolean(
        c.user &&
          (c.user.role === 'admin' ||
            c.user.role === 'technician' ||
            (customerId && c.user.id === customerId))
      )
  );
}

export function broadcastToChatSession(
  sessionId: string,
  event: string,
  data: unknown
): void {
  broadcastSse(
    event,
    data,
    (c) =>
      Boolean(
        (c.user && (c.user.role === 'admin' || c.user.role === 'technician')) ||
          c.chatSessionId === sessionId
      )
  );
}

export function getActiveSseCount(): number {
  return clients.size;
}
