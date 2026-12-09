import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import ts from 'typescript';
import * as casso from '../src/lib/casso.ts';
const require = createRequire(import.meta.url);

function handler() {
  const calls = { init: 0, saved: [], status: [] };
  const module = { exports: {} };
  const code = ts.transpileModule(readFileSync(new URL('../src/app/api/casso/webhook/route.ts', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  const context = vm.createContext({
    module, exports: module.exports, Buffer, console,
    process: { env: { CASSO_WEBHOOK_SECRET: 'unit-test-webhook-secret' } },
    require(name) {
      if (name === 'next/server') return { NextResponse: { json: (body, options) => Response.json(body, options) } };
      if (name === '@/lib/casso') return casso;
      if (name === '@/lib/db') return {
        initSchema: async () => { calls.init++; },
        upsertCassoTransactions: async txs => { calls.saved.push(...txs); return txs.length; },
        upsertSetting: async (key, value) => { calls.status.push({ key, value }); },
      };
      return require(name);
    },
  });
  vm.runInContext(code, context);
  return { post: module.exports.POST, calls };
}
function request(body, secret = 'unit-test-webhook-secret') {
  const req = new Request('https://example.test/api/casso/webhook', {
    method: 'POST', headers: { 'secure-token': secret, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  req.nextUrl = new URL(req.url);
  return req;
}

test('new-format webhook is persisted before a strict-mode success acknowledgment', async () => {
  const { post, calls } = handler();
  const response = await post(request({ error: 0, data: {
    id: 123, amount: 65000, description: 'test', transactionDateTime: '2026-12-08 10:20:00',
  } }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { success: true, ok: true, saved: 1, aepMatched: 1 });
  assert.equal(calls.saved[0].transactionId, '123');
  assert.equal(calls.saved[0].transactionAt, '2026-12-08T03:20:00.000Z');
  assert.equal(calls.status[0].value.saved, 1);
});

test('an invalid secret cannot initialize or mutate the database', async () => {
  const { post, calls } = handler();
  const response = await post(request({ data: [{ id: 123, amount: 65000 }] }, 'wrong'));
  assert.equal(response.status, 401);
  assert.equal(calls.init, 0);
  assert.equal(calls.saved.length, 0);
});

test('malformed incoming data requests a retry instead of claiming successful ingestion', async () => {
  const { post, calls } = handler();
  const response = await post(request({ data: [{ id: 124, amount: 165000, transactionDateTime: '2026-99-99 10:20:00' }] }));
  assert.equal(response.status, 422);
  assert.equal((await response.json()).success, false);
  assert.equal(calls.saved.length, 0);
});

test('a valid outgoing-only webhook is acknowledged without adding revenue', async () => {
  const { post, calls } = handler();
  const response = await post(request({ data: [{ id: 125, amount: -65000, when: '2026-12-08 10:20:00' }] }));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).saved, 0);
  assert.equal(calls.saved.length, 0);
});
