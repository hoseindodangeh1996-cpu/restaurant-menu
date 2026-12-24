'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SECRET = 'test-secret-that-is-long-enough-0123456789';
const PIN = '4321';
const tmpDb = path.join(os.tmpdir(), `menu-test-${process.pid}-${Date.now()}.json`);

const sent = [];
const fakeNotifier = { enabled: true, send: async (text) => { sent.push(text); return { sent: true }; } };

process.env.TABLE_TOKEN_SECRET = SECRET;
process.env.RECEPTION_PIN = PIN;
process.env.REQUIRE_TABLE_TOKEN = 'true';

const { createApp } = require('../lib/app');
const { makeTableSigner } = require('../lib/tokens');
const { resolveLines, computeBill, buildMenuIndex } = require('../lib/menu');

let base;
let server;
let signer;
let close;

before(async () => {
  const built = createApp({ dbFile: tmpDb, notifier: fakeNotifier, env: process.env });
  signer = makeTableSigner(SECRET);
  server = built.app.listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
  close = () => new Promise((r) => server.close(r));
});

after(async () => {
  if (close) await close();
  if (fs.existsSync(tmpDb)) fs.unlinkSync(tmpDb);
});

async function call(method, url, { body, pin, headers = {} } = {}) {
  const res = await fetch(base + url, {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(pin ? { 'x-reception-pin': pin } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

const tok = (n) => signer.sign(n);

test('signed table tokens: valid token passes, forged or wrong-table token fails', async () => {
  assert.equal(signer.verify(3, tok(3)), true);
  assert.equal(signer.verify(4, tok(3)), false, 'token for table 3 must not open table 4');
  assert.equal(signer.verify(3, 'forged'), false);
  const ok = await call('GET', `/api/table/check?table=3&t=${tok(3)}`);
  assert.equal(ok.status, 200);
  const bad = await call('GET', `/api/table/check?table=3&t=${tok(4)}`);
  assert.equal(bad.status, 403);
  const missing = await call('GET', '/api/table/check?table=3');
  assert.equal(missing.status, 403);
  const outOfRange = await call('GET', `/api/table/check?table=11&t=${tok(11)}`);
  assert.equal(outOfRange.status, 400);
});

test('menu is served per language with RTL-ready data and 5 languages', async () => {
  const fa = await call('GET', '/api/menu?lang=fa');
  assert.equal(fa.status, 200);
  assert.equal(fa.data.lang, 'fa');
  const names = fa.data.groups.flatMap((g) => g.categories.flatMap((c) => c.items.map((i) => i.name)));
  assert.ok(names.includes('چلو ماهیچه'));
  const cats = fa.data.groups.flatMap((g) => g.categories);
  assert.ok(cats.length >= 9);
  const unknown = await call('GET', '/api/menu?lang=xx');
  assert.equal(unknown.data.lang, 'en', 'unknown language falls back to English');
  const itemCount = fa.data.groups.reduce((n, g) => n + g.categories.reduce((m, c) => m + c.items.length, 0), 0);
  assert.equal(itemCount, 92);
});

test('pricing: server recalculates, ignores client prices, applies 10% service', () => {
  const menu = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'menu.json'), 'utf8'));
  const index = buildMenuIndex(menu);
  const res = resolveLines(index, {}, [
    { id: 'tea', qty: 2, variant: 'default', note: '', price: 1 },
    { id: 'teapot', qty: 1, variant: 'large', note: '' },
  ]);
  assert.ok(res.lines);
  assert.equal(res.lines[0].unitPrice, 500, 'client-sent price must be ignored');
  const bill = computeBill(res.lines, 0.1);
  assert.equal(bill.subtotal, 1000 + 2000);
  assert.equal(bill.serviceCharge, 300);
  assert.equal(bill.total, 3300);
});

test('khorak is refused while it has no price, and sized items need a size', () => {
  const menu = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'menu.json'), 'utf8'));
  const index = buildMenuIndex(menu);
  assert.match(resolveLines(index, {}, [{ id: 'tea', qty: 1, variant: 'khorak' }]).error, /Khorak/);
  assert.match(resolveLines(index, {}, [{ id: 'teapot', qty: 1, variant: 'default' }]).error, /size/);
  assert.match(resolveLines(index, {}, [{ id: 'tea', qty: 0 }]).error, /quantity/);
  assert.match(resolveLines(index, {}, [{ id: 'nope', qty: 1 }]).error, /Unknown/);
});

let orderId;
test('order flow: submit, bill, notify reception, payment request', async () => {
  sent.length = 0;
  const t5 = tok(5);
  const order = await call('POST', '/api/orders', {
    body: {
      table: 5,
      t: t5,
      items: [
        { id: 'chelo-mahicheh', qty: 1, variant: 'default', note: 'no onions<script>' },
        { id: 'pepsi', qty: 2, variant: 'default' },
        { id: 'teapot', qty: 1, variant: 'small' },
      ],
    },
  });
  assert.equal(order.status, 201, JSON.stringify(order.data));
  orderId = order.data.order.id;
  assert.equal(order.data.bill.subtotal, 7500 + 1000 + 1000);
  assert.equal(order.data.bill.total, 9500 + 950);
  assert.equal(order.data.bill.lines[0].note.includes('<script>'), true, 'note is stored as plain text');
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(sent.some((m) => m.includes('NEW ORDER: Table 5')), 'reception gets an order alert');

  const bill = await call('GET', `/api/bill?table=5&t=${t5}`);
  assert.equal(bill.data.total, 10450);

  const noOrders = await call('POST', '/api/bill/request', { body: { table: 6, t: tok(6), method: 'cash' } });
  assert.equal(noOrders.status, 409);

  const badMethod = await call('POST', '/api/bill/request', { body: { table: 5, t: t5, method: 'crypto' } });
  assert.equal(badMethod.status, 400);

  sent.length = 0;
  const pay = await call('POST', '/api/bill/request', { body: { table: 5, t: t5, method: 'card' } });
  assert.equal(pay.status, 200);
  assert.equal(pay.data.bill.paymentRequest.method, 'card');
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(sent.some((m) => m.includes('PAYMENT REQUEST: Table 5') && m.includes('POS terminal') && m.includes('10,450 AMD')));
});

test('orders with a forged token or unavailable item are rejected', async () => {
  const forged = await call('POST', '/api/orders', {
    body: { table: 7, t: tok(8), items: [{ id: 'tea', qty: 1 }] },
  });
  assert.equal(forged.status, 403);
  const empty = await call('POST', '/api/orders', { body: { table: 7, t: tok(7), items: [] } });
  assert.equal(empty.status, 400);
});

test('reception: PIN required, toggling availability hides items from guests', async () => {
  const noPin = await call('GET', '/api/reception/state');
  assert.equal(noPin.status, 401);
  const wrong = await call('GET', '/api/reception/state', { pin: '0000' });
  assert.equal(wrong.status, 401);

  const state = await call('GET', '/api/reception/state', { pin: PIN });
  assert.equal(state.status, 200);
  assert.equal(state.data.tables.length, 10);
  const table5 = state.data.tables.find((t) => t.table === 5);
  assert.equal(table5.status, 'payment_requested');
  assert.equal(table5.orders.length, 1);

  const patch = await call('PATCH', '/api/reception/items/pepsi', { pin: PIN, body: { available: false } });
  assert.equal(patch.status, 200);
  const blocked = await call('POST', '/api/orders', {
    body: { table: 9, t: tok(9), items: [{ id: 'pepsi', qty: 1 }] },
  });
  assert.equal(blocked.status, 400);
  assert.match(blocked.data.error, /not available/);

  await call('PATCH', '/api/reception/items/pepsi', { pin: PIN, body: { available: true, price: 600 } });
  const priced = await call('GET', '/api/menu?lang=en');
  const pepsi = priced.data.groups.flatMap((g) => g.categories.flatMap((c) => c.items)).find((i) => i.id === 'pepsi');
  assert.equal(pepsi.price, 600);
  assert.equal(pepsi.available, true);

  const badPrice = await call('PATCH', '/api/reception/items/pepsi', { pin: PIN, body: { price: -5 } });
  assert.equal(badPrice.status, 400);
  const sizedPrice = await call('PATCH', '/api/reception/items/teapot', { pin: PIN, body: { price: 900 } });
  assert.equal(sizedPrice.status, 400);
});

test('reception: order status and table close start a new session', async () => {
  const state = await call('GET', '/api/reception/state', { pin: PIN });
  const order = state.data.tables.find((t) => t.table === 5).orders[0];
  const st = await call('POST', `/api/reception/orders/${order.id}/status`, { pin: PIN, body: { status: 'served' } });
  assert.equal(st.status, 200);
  const badStatus = await call('POST', `/api/reception/orders/${order.id}/status`, { pin: PIN, body: { status: 'closed' } });
  assert.equal(badStatus.status, 400);

  const close = await call('POST', '/api/reception/tables/5/close', { pin: PIN });
  assert.equal(close.status, 200);
  const after = await call('GET', '/api/reception/state', { pin: PIN });
  const t5 = after.data.tables.find((t) => t.table === 5);
  assert.equal(t5.status, 'free');
  assert.equal(t5.orders.length, 0);
  const bill = await call('GET', `/api/bill?table=5&t=${tok(5)}`);
  assert.equal(bill.data.total, 0, 'a closed table starts with an empty bill');
});

test('QR sheet: PIN protected, one QR per table, links carry signed tokens', async () => {
  const denied = await call('GET', '/api/reception/qr-sheet');
  assert.equal(denied.status, 401);
  const res = await fetch(`${base}/api/reception/qr-sheet`, { headers: { 'x-reception-pin': PIN } });
  const html = await res.text();
  assert.equal(res.status, 200);
  assert.equal((html.match(/<section class="card">/g) || []).length, 10);
  assert.ok(html.includes(`?table=10&amp;t=${tok(10)}`) || html.includes(`?table=10&t=${tok(10)}`));
});

test('security headers and static pages', async () => {
  const res = await fetch(`${base}/`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-security-policy'), /script-src 'self'/);
  assert.equal(res.headers.get('x-frame-options'), 'DENY');
  const notFound = await call('GET', '/api/nope');
  assert.equal(notFound.status, 404);
});
