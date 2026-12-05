import { NextRequest } from 'next/server';
import { verifySessionToken } from '@/lib/serverAuth';
import { getServerSupabase } from '@/lib/serverSupabase';

const tables = [
  'profiles', 'transit_bookings', 'card_products', 'card_work_logs',
  'vehicles', 'driver_leaves',
];

export async function GET(request: NextRequest) {
  const token = request.cookies.get('bg_session')?.value;
  const user = token ? await verifySessionToken(token) : null;
  if (!user) return new Response(null, { status: 401 });

  const db = getServerSupabase();
  if (!db) return new Response(null, { status: 503 });

  // Keep database credentials and row payloads on the server.
  const channel = db.channel(`dashboard-events:${crypto.randomUUID()}`);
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
        void db.removeChannel(channel);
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

      send('retry: 5000\n\n');
      for (const table of tables) {
        channel.on('postgres_changes', { event: '*', schema: 'public', table }, () => {
          send('data: changed\n\n');
        });
      }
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
