// protocol.js - the request queue that runs on the solver side (inside the
// worker, or in-thread for worker:false). post(msg, transfer) sends to the caller.
import { Engine, CancelledError } from './engine.js';

export function createHandler(post) {
  let engine = null;
  let disposed = false;
  const queue = [];           // { id, req }
  let running = null;         // { id, cancel: null | 'cancelled' | 'superseded' }

  const fail = (id, name, message) => post({ type: 'error', id, name, message });

  async function pump() {
    if (running || !engine || disposed) return;
    const job = queue.shift();
    if (!job) return;
    running = { id: job.id, cancel: null };
    const me = running;
    try {
      const r = await engine.solve(job.req, () => me.cancel !== null);
      if (me.cancel) throw new CancelledError(me.cancel);
      post({ type: 'result', id: job.id, result: r }, [r.t.buffer, r.y.buffer, r.yEnd.buffer]);
    } catch (e) {
      if (e instanceof CancelledError) fail(job.id, me.cancel === 'superseded' ? 'SupersededError' : 'CancelledError', me.cancel ?? 'cancelled');
      else fail(job.id, e?.name ?? 'Error', e?.message ?? String(e));
    } finally {
      running = null;
      pump();
    }
  }

  return async function onMessage(msg) {
    switch (msg.type) {
      case 'init':
        try {
          engine = await Engine.create(msg.options);
          post({ type: 'ready' });
          pump();
        } catch (e) {
          post({ type: 'init-error', name: e?.name ?? 'Error', message: e?.message ?? String(e) });
        }
        break;
      case 'solve':
        if (msg.supersede) {
          for (const j of queue.splice(0)) fail(j.id, 'SupersededError', 'superseded');
          if (running) running.cancel = 'superseded';
        }
        queue.push({ id: msg.id, req: msg.req });
        pump();
        break;
      case 'cancel': {
        const i = queue.findIndex((j) => j.id === msg.id);
        if (i >= 0) fail(queue.splice(i, 1)[0].id, 'CancelledError', 'cancelled');
        else if (running?.id === msg.id) running.cancel = 'cancelled';
        break;
      }
      case 'dispose':
        disposed = true;
        for (const j of queue.splice(0)) fail(j.id, 'CancelledError', 'disposed');
        if (running) running.cancel = 'cancelled';
        engine?.dispose();
        engine = null;
        break;
    }
  };
}
