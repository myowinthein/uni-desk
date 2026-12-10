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
  let closeStream = (_closeController = true, _unsubscribe = true) => {};
  const stream = new ReadableStream({
    start(controller) {
      const sub = createSubscriber();
      let closed = false;
      let delivery = Promise.resolve();
      const unavailable = () => {
        if (closed) return;
        console.warn('Workspace live updates disconnected');
        closeStream(true, false);
      };
      const handshake = setTimeout(unavailable, 8000);
      closeStream = (closeController = true, unsubscribe = true) => {
        if (closed) return;
        closed = true;
        clearTimeout(handshake);
        req.signal.removeEventListener('abort', abort);
        if (unsubscribe) sub.unsubscribe().finally(() => sub.disconnect()).catch(() => {});
        else sub.disconnect();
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
      sub.on('error', unavailable);
      sub.on('close', unavailable);
      sub.subscribe(channel).then(() => {
        clearTimeout(handshake);
        send('event: ready\ndata: {}\n\n');
      }).catch(unavailable);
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
