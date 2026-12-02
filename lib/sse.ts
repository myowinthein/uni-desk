import { NextRequest } from 'next/server';
import { createSubscriber } from './pubsub';

const SSE_HEADERS = {
  'Content-Type': 'text/event-stream',
  'Cache-Control': 'private, no-store, no-transform',
  'Connection': 'keep-alive',
  'X-Accel-Buffering': 'no',
};

export function createChannelSSE(channel: string, req: NextRequest): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      const sub = createSubscriber();
      sub.on('error', console.error);
      sub.subscribe(channel).then(() => {
        // Start the HTTP stream once subscribed, even when there are no messages.
        if (!req.signal.aborted) controller.enqueue(encoder.encode(': connected\n\n'));
      }).catch(console.error);
      sub.on('message', (_ch: string, message: string) => {
        controller.enqueue(encoder.encode(`data: ${message}\n\n`));
      });
      req.signal.addEventListener('abort', () => {
        sub.unsubscribe().then(() => sub.disconnect()).catch(console.error);
        controller.close();
      });
    },
  });
  return new Response(stream, { headers: SSE_HEADERS });
}

export function requestUntil(request: NextRequest, expiresAt?: number | null) {
  if (expiresAt == null) return request;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(0, expiresAt - Date.now()));
  request.signal.addEventListener('abort', () => { clearTimeout(timer); controller.abort(); }, { once: true });
  return new NextRequest(request.url, { signal: controller.signal });
}
