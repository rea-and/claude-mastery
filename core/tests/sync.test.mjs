import test from 'node:test';
import assert from 'node:assert/strict';
import { merge, mergeMap, snapshot, SYNCED } from '../ui/src/sync-merge.js';
import { syncOnce, SyncError } from '../ui/src/sync-engine.js';

const empty = () => Object.fromEntries(SYNCED.map(k => [k, k === 'highlights' || k === 'exams' ? [] : {}]));
const data = patch => ({ ...empty(), ...patch });
const hl = (id, extra = {}) => ({ id, lesson: 'l1', color: 'yellow', note: '', text: `text ${id}`, prefix: '', suffix: '', created: 1, start: 0, end: 5, ...extra });

// ---------------------------------------------------------------- merge
test('first sync (empty base) unions both sides and never deletes', () => {
  const m = merge({}, data({ completed: { a: 1 }, highlights: [hl('h1')] }), data({ completed: { b: 2 }, highlights: [hl('h2')] }));
  assert.deepEqual(Object.keys(m.completed).sort(), ['a', 'b']);
  assert.deepEqual(m.highlights.map(h => h.id).sort(), ['h1', 'h2']);
});

test('a change on one side only is taken, including deletions', () => {
  const base = data({ completed: { a: 1, b: 2 }, bookmarks: { x: 1 } });
  const local = data({ completed: { a: 1 }, bookmarks: { x: 1 } });            // un-completed b locally
  const remote = data({ completed: { a: 1, b: 2, c: 3 }, bookmarks: {} });     // remote added c and removed bookmark x
  const m = merge(base, local, remote);
  assert.deepEqual(m.completed, { a: 1, c: 3 });
  assert.deepEqual(m.bookmarks, {});
});

test('delete on one side vs modify on the other keeps the modification', () => {
  const base = data({ quiz: { q1: { correct: false, picked: 0, at: 1 } } });
  const local = data({});                                                          // retried (deleted) locally
  const remote = data({ quiz: { q1: { correct: true, picked: 2, at: 5 } } });      // answered again elsewhere
  assert.deepEqual(merge(base, local, remote).quiz, remote.quiz);
});

test('quiz conflicts: the later answer wins; flashcards: later review wins', () => {
  const base = data({ quiz: { q: { at: 1, correct: false } }, cards: { c: { reps: 1, at: 10, due: 100 } } });
  const l = data({ quiz: { q: { at: 5, correct: true } }, cards: { c: { reps: 2, at: 50, due: 300 } } });
  const r = data({ quiz: { q: { at: 9, correct: false } }, cards: { c: { reps: 2, at: 40, due: 900 } } });
  const m = merge(base, l, r);
  assert.equal(m.quiz.q.at, 9);
  assert.equal(m.cards.c.at, 50);
});

test('legacy cards without timestamps: more repetitions wins, then later due date', () => {
  const m = mergeMap({}, { c: { reps: 3, due: 1 } }, { c: { reps: 5, due: 1 } }, (l, r) => (r.reps > l.reps ? r : l));
  assert.equal(m.c.reps, 5);
  const both = merge({}, data({ cards: { c: { reps: 2, due: 100 } } }), data({ cards: { c: { reps: 2, due: 200 } } }));
  assert.equal(both.cards.c.due, 200);
});

test('notes: edits on both devices are kept (concatenated once, idempotently)', () => {
  const base = data({ notes: { l1: 'start' } });
  const l = data({ notes: { l1: 'start\nmac edit' } });
  const r = data({ notes: { l1: 'start\nphone edit' } });
  const m = merge(base, l, r);
  assert.match(m.notes.l1, /mac edit/);
  assert.match(m.notes.l1, /phone edit/);
  const again = merge(base, m, r); // repeating after a failed upload changes nothing
  assert.equal(again.notes.l1, m.notes.l1);
  const sup = merge({ notes: { l1: 'a' }, ...empty() }, data({ notes: { l1: 'a b' } }), data({ notes: { l1: 'a b c' } }));
  assert.equal(sup.notes.l1, 'a b c'); // one contains the other: keep the longer
});

test('highlights: added/deleted/recolored on different devices all survive; offsets are ignored for comparison', () => {
  const base = data({ highlights: [hl('h1'), hl('h2', { note: 'n' })] });
  const local = data({ highlights: [hl('h1', { start: 99, end: 120 }), hl('h3')] });            // moved offsets only, deleted h2, added h3
  const remote = data({ highlights: [hl('h1', { color: 'pink', modified: 9 }), hl('h2', { note: 'n' })] }); // recolored h1
  const m = merge(base, local, remote);
  assert.deepEqual(m.highlights.map(h => h.id).sort(), ['h1', 'h3']);
  assert.equal(m.highlights.find(h => h.id === 'h1').color, 'pink');
});

test('highlight edited on both sides: the most recently modified wins', () => {
  const base = data({ highlights: [hl('h1')] });
  const m = merge(base, data({ highlights: [hl('h1', { note: 'mac', modified: 5 })] }), data({ highlights: [hl('h1', { note: 'phone', modified: 8 })] }));
  assert.equal(m.highlights[0].note, 'phone');
});

test('exams are an append-only union keyed by cert and time; activity takes the max', () => {
  const e = (cert, at) => ({ cert, at, score: 1, total: 2 });
  const base = data({ exams: [e('CCAR-F', 1)], activity: { '2026-11-29': 10 } });
  const l = data({ exams: [e('CCAR-F', 1), e('CCDV-F', 5)], activity: { '2026-11-29': 25 } });
  const r = data({ exams: [e('CCAR-F', 1), e('CCAR-F', 7)], activity: { '2026-11-29': 18, '2026-11-30': 4 } });
  const m = merge(base, l, r);
  assert.equal(m.exams.length, 3);
  assert.deepEqual(m.activity, { '2026-11-29': 25, '2026-11-30': 4 });
});

test('merge is idempotent and commutative on conflicts', () => {
  const base = data({ completed: { a: 1 } });
  const l = data({ completed: { a: 4, b: 2 }, quiz: { q: { at: 3 } }, notes: { n: 'x' } });
  const r = data({ completed: { a: 9, c: 3 }, quiz: { q: { at: 3 } }, notes: { n: 'y' } });
  const lr = merge(base, l, r), rl = merge(base, r, l);
  assert.deepEqual(lr.completed, rl.completed);
  assert.deepEqual(merge(base, lr, r), lr);
});

// ---------------------------------------------------------------- engine against a simulated cloud (ETag semantics like GrapesCtx)
function cloud() {
  const c = { doc: null, etag: null, n: 0, puts: 0, gets: 0, failNext: null, beforePut: null };
  c.request = async (method, { headers = {}, body } = {}) => {
    if (c.failNext) { const f = c.failNext; c.failNext = null; return f; }
    if (method === 'GET') {
      c.gets++;
      if (!c.doc) return { status: 404 };
      if (headers['If-None-Match'] === c.etag) return { status: 304, etag: c.etag };
      return { status: 200, etag: c.etag, json: JSON.parse(c.doc) };
    }
    if (c.beforePut) { const f = c.beforePut; c.beforePut = null; f(); }
    if (headers['If-None-Match'] === '*' && c.doc) return { status: 412 };
    if (headers['If-Match'] && headers['If-Match'] !== c.etag) return { status: 412 };
    c.doc = body; c.etag = `"v${++c.n}"`; c.puts++;
    return { status: c.puts === 1 && !headers['If-Match'] ? 201 : 200, etag: c.etag };
  };
  return c;
}
function device(cl, initial = empty()) {
  const d = { state: structuredClone(initial), meta: {} };
  d.sync = () => syncOnce({ request: cl.request, read: () => snapshot(d.state), apply: m => Object.assign(d.state, structuredClone(m)), meta: d.meta });
  return d;
}

test('engine: first sync uploads; a second device pulls; both end identical', async () => {
  const cl = cloud();
  const mac = device(cl, data({ completed: { a: 1 }, highlights: [hl('h1')] }));
  const phone = device(cl);
  assert.deepEqual(await mac.sync(), { pulled: false, pushed: true });
  assert.deepEqual(await phone.sync(), { pulled: true, pushed: false });
  assert.deepEqual(snapshot(phone.state), snapshot(mac.state));
});

test('engine: an unchanged cloud costs one 304 and no upload', async () => {
  const cl = cloud(); const mac = device(cl, data({ completed: { a: 1 } }));
  await mac.sync(); const puts = cl.puts;
  assert.deepEqual(await mac.sync(), { pulled: false, pushed: false });
  assert.equal(cl.puts, puts);
});

test('engine: edits on two devices merge; deletions propagate', async () => {
  const cl = cloud(); const mac = device(cl, data({ highlights: [hl('h1'), hl('h2')], completed: { a: 1 } }));
  const phone = device(cl); await mac.sync(); await phone.sync();
  mac.state.highlights = mac.state.highlights.filter(h => h.id !== 'h1');        // mac deletes h1
  phone.state.completed.b = 2; phone.state.highlights.push(hl('h3'));            // phone completes b, adds h3
  await mac.sync(); await phone.sync(); await mac.sync();
  for (const d of [mac, phone]) {
    assert.deepEqual(d.state.highlights.map(h => h.id).sort(), ['h2', 'h3']);
    assert.deepEqual(Object.keys(d.state.completed).sort(), ['a', 'b']);
  }
});

test('engine: a 412 (concurrent writer) is retried and merged, not lost', async () => {
  const cl = cloud(); const mac = device(cl, data({ completed: { a: 1 } })); const phone = device(cl);
  await mac.sync(); await phone.sync();
  mac.state.completed.m = 1; phone.state.completed.p = 1;
  cl.beforePut = () => { /* phone slips in between mac's GET and PUT */ cl.beforePut = null; cl.doc = JSON.stringify({ app: 'claude-mastery', v: 1, data: data({ completed: { a: 1, p: 1 } }) }); cl.etag = '"slipped"'; };
  await mac.sync();
  assert.deepEqual(Object.keys(mac.state.completed).sort(), ['a', 'm', 'p']);
  await phone.sync();
  assert.deepEqual(Object.keys(phone.state.completed).sort(), ['a', 'm', 'p']);
});

test('engine: a failed upload can be repeated without losing or duplicating anything', async () => {
  const cl = cloud(); const mac = device(cl, data({ completed: { a: 1 }, notes: { n: 'base' } })); const phone = device(cl);
  await mac.sync(); await phone.sync();
  phone.state.completed.p = 1; phone.state.notes.n = 'base\nphone'; await phone.sync();
  mac.state.notes.n = 'base\nmac';
  const real = cl.request;
  let calls = 0; const flaky = async (m, o) => (m === 'PUT' && ++calls === 1 ? { status: 0 } : real(m, o));
  const m2 = { request: flaky, read: () => snapshot(mac.state), apply: m => Object.assign(mac.state, structuredClone(m)), meta: mac.meta };
  await assert.rejects(syncOnce(m2), e => e instanceof SyncError && e.code === 'offline');
  await syncOnce(m2); await phone.sync();
  assert.equal(mac.state.notes.n.split('phone').length, 2); // appears once
  assert.equal(mac.state.notes.n.split('mac').length, 2);
  assert.deepEqual(snapshot(phone.state), snapshot(mac.state));
});

test('engine: if the cloud copy was deleted, local data is kept and re-uploaded', async () => {
  const cl = cloud(); const mac = device(cl, data({ completed: { a: 1 }, highlights: [hl('h1')] }));
  await mac.sync(); cl.doc = null; cl.etag = null;
  await mac.sync();
  assert.equal(mac.state.highlights.length, 1);
  assert.ok(cl.doc && JSON.parse(cl.doc).data.completed.a === 1);
});

test('engine: errors are classified; a newer document version is refused', async () => {
  const cl = cloud(); const d = device(cl, data({ completed: { a: 1 } }));
  cl.failNext = { status: 401 }; await assert.rejects(d.sync(), e => e.code === 'signin');
  cl.failNext = { status: 0 }; await assert.rejects(d.sync(), e => e.code === 'offline');
  await d.sync();
  cl.doc = JSON.stringify({ app: 'claude-mastery', v: 99, data: {} }); cl.etag = '"x"';
  await assert.rejects(device(cl).sync(), e => e.code === 'newer');
  cl.doc = JSON.stringify({ app: 'other' });
  await assert.rejects(device(cl).sync(), e => e.code === 'http');
});
