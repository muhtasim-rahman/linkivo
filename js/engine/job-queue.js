/**
 * Linkivo — js/engine/job-queue.js  (v2.1.0)
 * Purpose: persisted, resumable background jobs (import writes, bulk deletes, vault moves, sync, enrichment).
 *          Jobs live in the "jobs" store of the scope database, so they survive a reload; an interrupted job restarts from
 *          its saved cursor. Pause and stop are cooperative: the handler checks ctx.shouldStop() between chunks.
 * Job: { id, type, title, params, chip, status, cursor, total, done, failed, error, createdAt, updatedAt }
 *      status: queued | running | paused | stopped | failed | done
 * Handler: async (job, ctx) => void     ctx = { progress({done,total,failed,cursor}), shouldStop() -> null|'pause'|'stop' }
 * API: createJobQueue({ db, now, concurrency }) -> { register, enqueue, start, pause, resume, stop, retry, remove,
 *        get, list, subscribe, isBusy, whenIdle }
 */
import { createEmitter } from '../core/events.js';
import { newId } from '../core/utils.js';
import { log } from '../core/logger.js';

const STORE = 'jobs';
const FINAL = new Set(['done', 'failed', 'stopped']);

export function createJobQueue({ db, now = Date.now, concurrency = 1 }) {
  const handlers = new Map();
  const jobs = new Map();
  const wants = new Map(); // id -> 'pause' | 'stop'
  const bus = createEmitter();
  let active = 0;
  let idleWaiters = [];

  const snapshot = (j) => ({ ...j });
  const emit = (j) => bus.emit('job', snapshot(j));
  // v2.6.3: a `volatile` job (an import into a LOCKED folder) is kept in memory only: its address list must never reach the device's database (RULES section 3). A reload ends it; the person can import again.
  async function save(j) { j.updatedAt = now(); if (!j.volatile) { try { await db.put(STORE, j); } catch (e) { log.warn('jobs', 'could not save job', e); } } emit(j); }

  function checkIdle() {
    if (active === 0 && ![...jobs.values()].some((j) => j.status === 'queued' && handlers.has(j.type))) {
      const w = idleWaiters; idleWaiters = []; w.forEach((r) => r());
    }
  }

  async function run(job) {
    active++;
    job.status = 'running'; job.error = null; delete job.stopping; delete job.pausing; delete job.resuming;
    log.info('jobs', `job ${job.type} started`, { total: job.total });   // v2.6.4: visible in Settings > Advanced > Debug log
    log.info('jobs', `job ${job.type} ${job.status}`, { done: job.done, total: job.total, failed: job.failed });
    wants.delete(job.id);
    await save(job);
    let lastSave = 0;
    const ctx = {
      shouldStop: () => wants.get(job.id) || null,
      progress(p = {}) {
        if (p.done != null) job.done = p.done;
        if (p.total != null) job.total = p.total;
        if (p.failed != null) job.failed = p.failed;
        if ('cursor' in p) job.cursor = p.cursor;
        if ('phase' in p) job.phase = p.phase || '';   // v2.6.3: a short label for what the job is doing now ("Second try"), shown by the chip and the Background jobs panel
        job.updatedAt = now();
        emit(job);
        if (job.updatedAt - lastSave > 250) { lastSave = job.updatedAt; db.put(STORE, job).catch(() => {}); }
      }
    };
    try {
      await handlers.get(job.type)(job, ctx);
      const want = wants.get(job.id);
      job.status = want === 'pause' ? 'paused' : want === 'stop' ? 'stopped' : 'done';
      if (job.status === 'stopped') job.error = 'Stopped by user';   // v2.6.8 (owner): the row says who stopped it
    } catch (e) {
      job.status = wants.get(job.id) === 'stop' ? 'stopped' : e && e.pause ? 'paused' : 'failed';   // v2.5.3: a handler may ask to be paused (the locked folders must be unlocked first)
      job.error = job.status === 'stopped' ? 'Stopped by user' : String(e && e.message ? e.message : e).slice(0, 200);
      if (!(e && e.pause)) log.error('jobs', `job ${job.type} failed`, e);
    }
    wants.delete(job.id); delete job.stopping; delete job.pausing;
    await save(job);
    active--;
    kick();
    checkIdle();
  }

  function kick() {
    while (active < concurrency) {
      const next = [...jobs.values()].filter((j) => j.status === 'queued' && handlers.has(j.type)).sort((a, b) => a.createdAt - b.createdAt)[0];
      if (!next) break;
      run(next);
    }
  }

  const api = {
    register(type, handler) { handlers.set(type, handler); kick(); },
    async enqueue({ type, title = '', params = {}, chip = false, volatile = false }) {
      const t = now();
      const job = { id: newId(t), type, title, params, chip, ...(volatile ? { volatile: true } : {}), status: 'queued', cursor: null, total: 0, done: 0, failed: 0, error: null, createdAt: t, updatedAt: t };
      jobs.set(job.id, job);
      await save(job);
      kick();
      return snapshot(job);
    },
    /** Boot: load saved jobs; a job that was running when the page closed goes back to the queue and resumes from its cursor. */
    async start() {
      for (const j of await db.getAll(STORE)) { if (j.status === 'running') j.status = 'queued'; jobs.set(j.id, j); }
      kick();
    },
    pause(id) { const j = jobs.get(id); if (!j) return; if (j.status === 'running') { wants.set(id, 'pause'); j.pausing = true; emit(j); } else if (j.status === 'queued') { j.status = 'paused'; save(j); } },
    resume(id) { const j = jobs.get(id); if (j && j.status === 'paused') { j.status = 'queued'; j.resuming = true; emit(j); save(j).then(kick); } },   // v2.6.13 (owner): `pausing` / `resuming` = pressed, not done yet
    // v2.6.8 (owner): Stop answers at once: a running job is marked `stopping` right away (the panel shows a spinner on the button and "Stopping..."), a waiting or paused one is stopped on the spot. The note "Stopped by user" stays on the row.
    stop(id) { const j = jobs.get(id); if (!j) return; if (j.status === 'running') { wants.set(id, 'stop'); j.stopping = true; emit(j); } else if (j.status === 'queued' || j.status === 'paused') { j.status = 'stopped'; j.error = 'Stopped by user'; save(j); } },
    retry(id) { const j = jobs.get(id); if (j && (j.status === 'failed' || j.status === 'stopped')) { j.status = 'queued'; j.error = null; save(j).then(kick); } },
    async remove(id) { const j = jobs.get(id); if (j && FINAL.has(j.status)) { jobs.delete(id); await db.deleteMany(STORE, [id]); bus.emit('removed', id); } },
    get: (id) => (jobs.has(id) ? snapshot(jobs.get(id)) : null),
    list: () => [...jobs.values()].map(snapshot),
    subscribe: (fn) => bus.on('job', fn),
    onRemoved: (fn) => bus.on('removed', fn),
    isBusy: () => active > 0 || [...jobs.values()].some((j) => j.status === 'queued' || j.status === 'running'),
    whenIdle() { return new Promise((r) => { if (!api.isBusy()) r(); else { idleWaiters.push(r); } }); }
  };
  return api;
}
