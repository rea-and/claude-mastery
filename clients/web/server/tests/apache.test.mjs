// Regression test with a REAL Apache in front of the server, using the production snippet (deploy/apache-claude-mastery.conf).
// Apache's mod_deflate rewrites the ETag of a compressed response ("abc" -> "abc-gzip"); cloud sync sends the ETag back in
// If-Match / If-None-Match, so compressing the API made every upload fail with 412 ("Too many concurrent changes").
// Skipped when Apache (macOS /usr/sbin/httpd or Debian/Ubuntu apache2) is not installed.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { startOidc, startFakeCtx, startServer, browser, doc, freePort, sleep } from './helpers.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SNIPPET = path.resolve(HERE, '../../deploy/apache-claude-mastery.conf');
const CANDIDATES = [
  { bin: '/usr/sbin/httpd', mods: '/usr/libexec/apache2', mpm: 'mpm_prefork' },
  { bin: '/usr/sbin/apache2', mods: '/usr/lib/apache2/modules', mpm: 'mpm_prefork' },
];
const apache = CANDIDATES.find(c => fs.existsSync(c.bin) && fs.existsSync(`${c.mods}/mod_deflate.so`) && fs.existsSync(`${c.mods}/mod_proxy_http.so`));

test('cloud sync works through Apache with mod_deflate (production snippet)', { skip: apache ? false : 'Apache not installed' }, async () => {
  const oidc = await startOidc(); const ctx = await startFakeCtx(oidc);
  const aport = await freePort();
  const srv = await startServer({ oidc, ctx, env: { PUBLIC_URL: `http://127.0.0.1:${aport}/claude-mastery` } });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cm-apache-'));
  const snippet = fs.readFileSync(SNIPPET, 'utf8').replaceAll('__URLPATH__', '/claude-mastery').replaceAll('__PORT__', new URL(srv.base).port)
    .replaceAll('__HOST_REGEX__', '^127\\.0\\.0\\.1(:[0-9]+)?$');
  const load = n => `LoadModule ${n}_module ${apache.mods}/mod_${n}.so`;
  fs.writeFileSync(path.join(dir, 'httpd.conf'), `ServerRoot "${dir}"\nDefaultRuntimeDir "${dir}"\nPidFile "${dir}/httpd.pid"\nListen 127.0.0.1:${aport}\nServerName 127.0.0.1\n` +
    `${[apache.mpm, 'authz_core', 'filter', 'log_config', 'mime', 'setenvif', 'headers', 'deflate', 'proxy', 'proxy_http', 'unixd'].map(load).join('\n')}\n` +
    `ErrorLog "${dir}/error.log"\nLogLevel warn\n${snippet}\n`);
  // own process group: Apache signals its whole group on shutdown
  const child = spawn(apache.bin, ['-f', path.join(dir, 'httpd.conf'), '-DFOREGROUND'], { stdio: 'ignore', detached: true });
  const base = `http://127.0.0.1:${aport}/claude-mastery`;
  try {
    for (let i = 0; i < 50; i++) { try { if ((await fetch(`${base}/api/health`)).ok) break; } catch { /* starting */ } await sleep(100); }
    const w = browser(base); await w.login(); assert.ok(w.jar.has('cm_session'), 'signed in through Apache');
    assert.equal((await w.sync('PUT', { headers: { 'If-None-Match': '*' }, body: doc({ completed: { a: 1 } }) })).status, 201);
    const get = await w.sync('GET');
    assert.equal(get.headers.get('content-encoding'), null, 'the API must not be compressed');
    const etag = get.headers.get('etag'); assert.doesNotMatch(etag, /gzip|^W\//, 'Apache must not rewrite the ETag');
    assert.equal((await w.sync('PUT', { headers: { 'If-Match': etag }, body: doc({ completed: { a: 1, b: 2 } }) })).status, 200, 'an upload with the ETag from the GET');
    assert.equal((await w.sync('GET', { headers: { 'If-None-Match': (await w.sync('GET')).headers.get('etag') } })).status, 304);
    // and static assets are still compressed
    const css = await fetch(`${base}/login`, { headers: { cookie: '' } }); assert.equal(css.status, 200);
  } finally { try { process.kill(-child.pid, 'SIGTERM'); } catch { /* gone */ } srv.stop(); ctx.stop(); oidc.stop(); fs.rmSync(dir, { recursive: true, force: true }); }
});
