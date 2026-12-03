import { NextRequest } from 'next/server';
import { createSubscriber } from './pubsub';

const SSE_HEADERS = {
  'Content-Type': 'text/event-stream',
  'Cache-Control': 'private, no-store, no-transform',
  'Connection': 'keep-alive',
  'X-Accel-Buffering': 'no',
};

export function createChannelSSE(channel: string, req: NextRequest, authorize?: () => Promise<boolean>, include?: (message: string) => boolean): Response {
  const encoder = new TextEncoder();
  let closeStream = (_closeController = true) => {};
  const stream = new ReadableStream({
    start(controller) {
      const sub = createSubscriber();
      let closed = false;
      let delivery = Promise.resolve();
      closeStream = (closeController = true) => {
        if (closed) return;
        closed = true;
        req.signal.removeEventListener('abort', abort);
        sub.unsubscribe().then(() => sub.disconnect()).catch(() => sub.disconnect());
        if (closeController) controller.close();
      };
      const abort = () => closeStream();
      const send = (frame: string) => {
        if (closed) return;
        if (!authorize) { controller.enqueue(encoder.encode(frame)); return; }
        // Serialize checks so asynchronous authorization preserves event order.
        delivery = delivery.then(async () => {
          if (closed) return;
          const permitted = await authorize();
          if (closed) return;
          if (!permitted) { closeStream(); return; }
          controller.enqueue(encoder.encode(frame));
        }).catch(() => closeStream());
      };
      req.signal.addEventListener('abort', abort, { once: true });
      if (req.signal.aborted) { closeStream(); return; }
      sub.on('error', console.error);
      sub.subscribe(channel).then(() => {
        // Start the HTTP stream once subscribed, even when there are no messages.
        send(': connected\n\n');
      }).catch(console.error);
      sub.on('message', (_ch: string, message: string) => {
        if (!include || include(message)) send(`data: ${message}\n\n`);
      });
    },
    cancel() { closeStream(false); },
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
