'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const express = require('express');

const { makeTableSigner, safeEqual } = require('./tokens');
const { createStore } = require('./store');
const {
  buildMenuIndex,
  buildMenuView,
  resolveLines,
  computeBill,
  localize,
} = require('./menu');
const { createNotifier } = require('./notify');
const { rateLimit } = require('./rate-limit');
const { buildTableLinks, renderQrSheetHtml, withTrailingSlash } = require('./qr');

const ROOT = path.join(__dirname, '..');
const ORDER_STATUSES = ['new', 'preparing', 'served'];
const PAYMENT_METHODS = ['card', 'cash'];

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function newId(prefix) {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

function money(n) {
  return `${Number(n).toLocaleString('en-US')} AMD`;
}

function createApp(options = {}) {
  const env = options.env || process.env;
  const settings = readJson(path.join(ROOT, 'data', 'settings.json'));
  const menu = readJson(path.join(ROOT, 'data', 'menu.json'));
  const menuIndex = buildMenuIndex(menu);
  const serviceRate = settings.serviceChargeRate;
  const tableCount = settings.tableCount;
  const restaurantName = settings.restaurant.name;

  const requireToken = String(env.REQUIRE_TABLE_TOKEN ?? 'true') !== 'false';
  const secret = env.TABLE_TOKEN_SECRET || crypto.randomBytes(32).toString('hex');
  if (!env.TABLE_TOKEN_SECRET) {
    console.warn('[config] TABLE_TOKEN_SECRET not set: using a random secret. QR codes will break on restart.');
  }
  const signer = makeTableSigner(secret);

  const pin = env.RECEPTION_PIN || '';
  if (!pin) console.warn('[config] RECEPTION_PIN not set: reception dashboard is disabled.');

  const notifier =
    options.notifier ||
    createNotifier({ botToken: env.TELEGRAM_BOT_TOKEN, chatId: env.TELEGRAM_CHAT_ID });

  const store = createStore(options.dbFile || path.join(ROOT, 'data', 'db.json'), {
    version: 1,
    tables: {},
    orders: [],
    overrides: {},
  });

  // Every table gets a session id; a session is one dining visit (closed by reception).
  store.update((db) => {
    for (let n = 1; n <= tableCount; n += 1) {
      db.tables[n] ||= { session: newId('ses'), paymentRequest: null };
    }
  });

  // Item photos live in public/img/menu/<itemId>.jpg. Items without a photo show no image block.
  const photoDir = path.join(ROOT, 'public', 'img', 'menu');
  const photoCache = new Map();
  function hasPhoto(itemId) {
    if (!photoCache.has(itemId)) {
      photoCache.set(itemId, fs.existsSync(path.join(photoDir, `${itemId}.jpg`)));
    }
    return photoCache.get(itemId);
  }

  function pickLang(value) {
    return settings.languages.includes(value) ? value : settings.defaultLanguage;
  }

  function parseTable(value) {
    const n = Number(value);
    return Number.isInteger(n) && n >= 1 && n <= tableCount ? n : null;
  }

  // Returns { table } or { status, error }.
  function authorizeTable(source) {
    const table = parseTable(source.table);
    if (!table) return { status: 400, error: 'Invalid table number' };
    if (requireToken && !signer.verify(table, source.t)) {
      return { status: 403, error: 'This table link is not valid. Please scan the QR code on your table.' };
    }
    return { table };
  }

  function sessionOrders(db, table) {
    const session = db.tables[table].session;
    return db.orders.filter((o) => o.table === table && o.session === session);
  }

  function billFor(db, table) {
    const orders = sessionOrders(db, table);
    const lines = orders.flatMap((o) => o.lines);
    return { ...computeBill(lines, serviceRate), lines, orderCount: orders.length };
  }

  function tableStatus(db, table) {
    const t = db.tables[table];
    if (t.paymentRequest) return 'payment_requested';
    return sessionOrders(db, table).some((o) => o.status !== 'closed') ? 'active' : 'free';
  }

  function publicBill(db, table) {
    const bill = billFor(db, table);
    return {
      table,
      status: tableStatus(db, table),
      subtotal: bill.subtotal,
      serviceCharge: bill.serviceCharge,
      serviceChargeRate: serviceRate,
      total: bill.total,
      lines: bill.lines.map(({ name, variantLabel, qty, unitPrice, lineTotal, note }) => ({
        name,
        variantLabel,
        qty,
        unitPrice,
        lineTotal,
        note,
      })),
      paymentRequest: db.tables[table].paymentRequest,
    };
  }

  function orderAlertText(table, order, bill) {
    const lines = order.lines.map((l) => {
      const label = l.variantLabel ? ` (${l.variantLabel})` : '';
      const note = l.note ? `\n    note: ${l.note}` : '';
      return `• ${l.qty}× ${l.name}${label}${note}`;
    });
    return [
      `🧾 NEW ORDER: Table ${table}`,
      `Order ${order.id}`,
      ...lines,
      '',
      `Order subtotal: ${money(order.subtotal)} (service is added once, on the table bill)`,
      `Table total so far: ${money(bill.total)}`,
    ].join('\n');
  }

  function paymentAlertText(table, method, total) {
    const how =
      method === 'card'
        ? 'Card: bring the POS terminal'
        : 'Cash: bring the receipt and invoice';
    return [
      `💳 PAYMENT REQUEST: Table ${table}`,
      `Method: ${how}`,
      `Amount: ${money(total)} (incl. ${Math.round(serviceRate * 100)}% service)`,
    ].join('\n');
  }

  // In-memory activity log for the reception dashboard (last 200 events).
  const events = [];
  function logEvent(type, detail) {
    events.push({ at: new Date().toISOString(), type, ...detail });
    if (events.length > 200) events.shift();
  }

  function notify(text, meta) {
    // Alerts must never block or fail the guest's request. The outcome is logged for debugging.
    notifier
      .send(text)
      .then((r) => logEvent('telegram', { ...meta, sent: r.sent, reason: r.reason || null }))
      .catch((err) => logEvent('telegram', { ...meta, sent: false, reason: err.name || 'error' }));
  }

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', env.TRUST_PROXY === '1' ? 1 : false);

  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
      'X-Frame-Options': 'DENY',
      'Content-Security-Policy':
        "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; " +
        "connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
    });
    next();
  });

  app.use(express.json({ limit: '16kb' }));

  const orderLimiter = rateLimit({ windowMs: 60_000, max: 30 });
  const receptionLimiter = rateLimit({ windowMs: 60_000, max: 120 });

  // ---------- Public API (guest) ----------

  app.get('/api/config', (req, res) => {
    res.json({
      restaurant: restaurantName,
      currency: settings.restaurant.currency,
      serviceChargeRate: serviceRate,
      tableCount,
      languages: settings.languages,
      rtlLanguages: settings.rtlLanguages,
      defaultLanguage: settings.defaultLanguage,
      requireTableToken: requireToken,
    });
  });

  app.get('/api/menu', (req, res) => {
    const lang = pickLang(req.query.lang);
    res.json({ lang, ...buildMenuView(menu, store.get().overrides, lang, hasPhoto) });
  });

  app.get('/api/table/check', (req, res) => {
    const auth = authorizeTable(req.query);
    if (auth.error) return res.status(auth.status).json({ ok: false, error: auth.error });
    res.json({ ok: true, table: auth.table });
  });

  app.get('/api/bill', (req, res) => {
    const auth = authorizeTable(req.query);
    if (auth.error) return res.status(auth.status).json({ error: auth.error });
    res.json(publicBill(store.get(), auth.table));
  });

  app.post('/api/orders', orderLimiter, (req, res) => {
    const body = req.body || {};
    const auth = authorizeTable(body);
    if (auth.error) return res.status(auth.status).json({ error: auth.error });

    const overrides = store.get().overrides;
    const resolved = resolveLines(menuIndex, overrides, body.items);
    if (resolved.error) {
      logEvent('rejected', { table: auth.table, reason: resolved.error });
      return res.status(400).json({ error: resolved.error });
    }

    const table = auth.table;
    const order = {
      id: newId('ord'),
      table,
      session: null,
      createdAt: new Date().toISOString(),
      status: 'new',
      lines: resolved.lines,
      subtotal: resolved.lines.reduce((sum, l) => sum + l.lineTotal, 0),
    };

    const bill = store.update((db) => {
      order.session = db.tables[table].session;
      db.orders.push(order);
      return publicBill(db, table);
    });

    logEvent('order', { table, orderId: order.id, lines: order.lines.length, subtotal: order.subtotal });
    notify(orderAlertText(table, order, bill), { kind: 'order', table });
    res.status(201).json({ ok: true, order: { id: order.id, subtotal: order.subtotal }, bill });
  });

  app.post('/api/bill/request', orderLimiter, (req, res) => {
    const body = req.body || {};
    const auth = authorizeTable(body);
    if (auth.error) return res.status(auth.status).json({ error: auth.error });
    if (!PAYMENT_METHODS.includes(body.method)) {
      return res.status(400).json({ error: 'Choose card or cash' });
    }

    const table = auth.table;
    const result = store.update((db) => {
      const bill = billFor(db, table);
      if (bill.orderCount === 0) return { error: 'No orders for this table yet' };
      db.tables[table].paymentRequest = {
        method: body.method,
        total: bill.total,
        requestedAt: new Date().toISOString(),
      };
      return { bill: publicBill(db, table) };
    });

    if (result.error) return res.status(409).json({ error: result.error });
    logEvent('payment', { table, method: body.method, total: result.bill.total });
    notify(paymentAlertText(table, body.method, result.bill.total), { kind: 'payment', table });
    res.json({ ok: true, bill: result.bill });
  });

  // ---------- Reception API (PIN protected) ----------

  const reception = express.Router();
  reception.use(receptionLimiter);
  reception.use((req, res, next) => {
    if (!pin) return res.status(503).json({ error: 'Reception PIN is not configured on the server' });
    if (!safeEqual(req.get('x-reception-pin') || '', pin)) {
      return res.status(401).json({ error: 'Wrong PIN' });
    }
    next();
  });

  reception.get('/state', (req, res) => {
    const db = store.get();
    const tables = [];
    for (let n = 1; n <= tableCount; n += 1) {
      const view = publicBill(db, n);
      view.orders = sessionOrders(db, n).map((o) => ({
        id: o.id,
        createdAt: o.createdAt,
        status: o.status,
        subtotal: o.subtotal,
        lines: o.lines,
      }));
      tables.push(view);
    }
    const items = menu.items.map((item) => {
      const ov = db.overrides[item.id] || {};
      return {
        id: item.id,
        name: localize(item.name, 'en'),
        category: item.category,
        editablePrice: !item.sizes,
        price: item.sizes ? null : typeof ov.price === 'number' ? ov.price : item.price,
        sizes: (item.sizes || []).map((s) => ({ id: s.id, price: s.price })),
        available: ov.available !== false,
      };
    });
    res.json({
      restaurant: restaurantName,
      serviceChargeRate: serviceRate,
      telegram: { configured: notifier.enabled },
      tables,
      items,
      events: events.slice(-100).reverse(),
    });
  });

  reception.post('/orders/:id/status', (req, res) => {
    const status = req.body && req.body.status;
    if (!ORDER_STATUSES.includes(status)) {
      return res.status(400).json({ error: 'Status must be new, preparing or served' });
    }
    const found = store.update((db) => {
      const order = db.orders.find((o) => o.id === req.params.id);
      if (!order || order.status === 'closed') return false;
      order.status = status;
      order.updatedAt = new Date().toISOString();
      return order.table;
    });
    if (found) logEvent('status', { table: found, orderId: req.params.id, status });
    if (!found) return res.status(404).json({ error: 'Order not found' });
    res.json({ ok: true });
  });

  reception.post('/tables/:n/close', (req, res) => {
    const table = parseTable(req.params.n);
    if (!table) return res.status(400).json({ error: 'Invalid table number' });
    store.update((db) => {
      for (const order of sessionOrders(db, table)) {
        order.status = 'closed';
        order.closedAt = new Date().toISOString();
      }
      db.tables[table] = { session: newId('ses'), paymentRequest: null };
    });
    logEvent('close', { table });
    res.json({ ok: true });
  });

  reception.patch('/items/:id', (req, res) => {
    const item = menuIndex.get(req.params.id);
    if (!item) return res.status(404).json({ error: 'Item not found' });
    const { available, price } = req.body || {};
    if (available !== undefined && typeof available !== 'boolean') {
      return res.status(400).json({ error: 'available must be true or false' });
    }
    if (price !== undefined) {
      if (item.sizes) return res.status(400).json({ error: 'This item has sizes; edit menu.json to change them' });
      if (!Number.isInteger(price) || price < 0 || price > 10_000_000) {
        return res.status(400).json({ error: 'Price must be a whole number of AMD' });
      }
    }
    logEvent('item', { itemId: item.id, available, price });
    store.update((db) => {
      const current = db.overrides[item.id] || {};
      db.overrides[item.id] = {
        ...current,
        ...(available !== undefined ? { available } : {}),
        ...(price !== undefined ? { price } : {}),
      };
    });
    res.json({ ok: true });
  });

  reception.get('/qr-sheet', async (req, res, next) => {
    try {
      const baseUrl = env.PUBLIC_BASE_URL || `${req.protocol}://${req.get('host')}/`;
      const links = buildTableLinks({ baseUrl: withTrailingSlash(baseUrl), tableCount, signer });
      const html = await renderQrSheetHtml({ links, restaurantName });
      // The sheet uses an inline <style> block, so allow inline styles on this one response only.
      res.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; img-src data:");
      res.type('html').send(html);
    } catch (err) {
      next(err);
    }
  });

  app.use('/api/reception', reception);

  // ---------- Static files and errors ----------

  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
  app.use(express.static(path.join(ROOT, 'public'), { index: 'index.html' }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed' || err.type === 'entity.too.large') {
      return res.status(400).json({ error: 'Bad request' });
    }
    console.error('[error]', err);
    res.status(500).json({ error: 'Something went wrong. Please try again.' });
  });

  return { app, signer, store, notifier };
}

module.exports = { createApp };
