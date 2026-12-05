import { NextRequest } from 'next/server';
import { verifySessionToken } from '@/lib/serverAuth';
import { createServerSupabase, DASHBOARD_CHANGE_TOPIC } from '@/lib/serverSupabase';

export async function GET(request: NextRequest) {
  const token = request.cookies.get('bg_session')?.value;
  const user = token ? await verifySessionToken(token) : null;
  if (!user) return new Response(null, { status: 401 });

  const db = createServerSupabase();
  if (!db) return new Response(null, { status: 503 });

  // Keep database credentials and row payloads on the server.
  const channel = db.channel(DASHBOARD_CHANGE_TOPIC, { config: { private: true } });
  const encoder = new TextEncoder();
  let dispose = () => {};
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      const send = (event: string) => {
        if (!closed) controller.enqueue(encoder.encode(event));
      };
      const heartbeat = setInterval(() => {
        if (Date.now() >= user.exp * 1000) stop();
        else send(': heartbeat\n\n');
      }, 10000);

      dispose = () => {
        if (closed) return;
        closed = true;
        clearInterval(heartbeat);
        request.signal.removeEventListener('abort', stop);
        db.realtime.disconnect();
      };
      function stop() {
        if (closed) return;
        dispose();
        controller.close();
      }
      request.signal.addEventListener('abort', stop, { once: true });
      if (request.signal.aborted) {
        stop();
        return;
      }

      send('retry: 1000\n\n');
      channel.on('broadcast', { event: 'changed' }, message => {
        const { table, bookingId } = message.payload ?? {};
        if (table === 'transit_bookings' && typeof bookingId === 'string') {
          send(`data: booking:${encodeURIComponent(bookingId)}\n\n`);
        } else {
          send(table === 'transit_bookings' ? 'data: bookings\n\n' : 'data: changed\n\n');
        }
      });
      channel.subscribe(status => {
        if (status === 'SUBSCRIBED') send('data: ready\n\n');
        else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') stop();
      });
    },
    cancel() { dispose(); },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'private, no-cache, no-transform',
      'X-Accel-Buffering': 'no',
    },
  });
}
