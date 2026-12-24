'use strict';

// Demo layer for the static GitHub Pages build. Replaces the server API with JSON files
// and keeps orders in this browser only. Not included in the real server build.
(function () {
  const url = new URL(location.href);
  if (!url.searchParams.get('table')) {
    url.searchParams.set('table', '1');
    history.replaceState(null, '', url);
  }

  const DEMO_BASE = new URL('demo/', location.href).href;
  const cache = {};
  const load = (name) => (cache[name] ||= fetch(DEMO_BASE + name).then((r) => {
    if (!r.ok) throw new Error('Could not load demo data');
    return r.json();
  }));

  const ordersKey = (table) => `demo:orders:${table}`;
  const readTable = (table) =>
    JSON.parse(localStorage.getItem(ordersKey(table)) || '{"orders":[],"paymentRequest":null}');
  const writeTable = (table, value) => localStorage.setItem(ordersKey(table), JSON.stringify(value));

  function fail(status, message) {
    const err = new Error(message);
    err.status = status;
    throw err;
  }

  function indexItems(menu) {
    const map = new Map();
    for (const g of menu.groups) for (const c of g.categories) for (const i of c.items) map.set(i.id, i);
    return map;
  }

  function resolveLine(item, raw) {
    const name = item.name;
    if (!item) fail(400, 'Unknown menu item');
    const qty = raw.qty;
    if (!Number.isInteger(qty) || qty < 1 || qty > 20) fail(400, `Invalid quantity for ${name}`);
    const variant = raw.variant || 'default';
    let unitPrice;
    let variantLabel = '';
    if (item.sizes && item.sizes.length) {
      const size = item.sizes.find((s) => s.id === variant);
      if (!size) fail(400, `Choose a size for ${name}`);
      unitPrice = size.price;
      variantLabel = size.label;
    } else if (variant === 'khorak') {
      if (item.khorakPrice == null) fail(400, `Khorak is not available for ${name}`);
      unitPrice = item.khorakPrice;
      variantLabel = 'Khorak';
    } else {
      unitPrice = item.price;
    }
    const note = typeof raw.note === 'string' ? raw.note.replace(/\s+/g, ' ').trim().slice(0, 140) : '';
    return { itemId: item.id, name, variant, variantLabel, qty, unitPrice, lineTotal: unitPrice * qty, note };
  }

  function bill(table, rate, state) {
    const lines = state.orders.flatMap((o) => o.lines);
    const subtotal = lines.reduce((sum, l) => sum + l.lineTotal, 0);
    const serviceCharge = Math.round(subtotal * rate);
    return {
      table,
      status: state.paymentRequest ? 'payment_requested' : state.orders.length ? 'active' : 'free',
      subtotal,
      serviceCharge,
      serviceChargeRate: rate,
      total: subtotal + serviceCharge,
      lines: lines.map(({ name, variantLabel, qty, unitPrice, lineTotal, note }) => ({
        name, variantLabel, qty, unitPrice, lineTotal, note,
      })),
      paymentRequest: state.paymentRequest,
    };
  }

  window.demoApi = async function (path, options = {}) {
    const u = new URL(path, location.href);
    const route = u.pathname.split('/api/')[1] || '';
    const config = await load('config.json');
    const table = Number(u.searchParams.get('table') || (options.body && options.body.table));
    const body = options.body || {};
    const rate = config.serviceChargeRate;
    const checkTable = () => {
      if (!Number.isInteger(table) || table < 1 || table > config.tableCount) fail(400, 'Invalid table number');
    };

    if (route === 'config') return config;
    if (route.startsWith('menu')) {
      const lang = config.languages.includes(u.searchParams.get('lang')) ? u.searchParams.get('lang') : config.defaultLanguage;
      return load(`menu-${lang}.json`);
    }
    if (route === 'table/check') {
      checkTable();
      return { ok: true, table };
    }
    if (route === 'bill') {
      checkTable();
      return bill(table, rate, readTable(table));
    }
    if (route === 'orders' && options.method === 'POST') {
      checkTable();
      const menu = await load('menu-en.json');
      const index = indexItems(menu);
      const items = Array.isArray(body.items) ? body.items : [];
      if (items.length === 0) fail(400, 'Cart is empty');
      const lines = items.map((raw) => {
        const item = index.get(raw && raw.id);
        if (!item) fail(400, 'Unknown menu item');
        return resolveLine(item, raw);
      });
      const state = readTable(table);
      const order = {
        id: `demo_${Date.now().toString(36)}`,
        createdAt: new Date().toISOString(),
        lines,
      };
      state.orders.push(order);
      writeTable(table, state);
      const subtotal = lines.reduce((s, l) => s + l.lineTotal, 0);
      return { ok: true, order: { id: order.id, subtotal }, bill: bill(table, rate, state) };
    }
    if (route === 'bill/request' && options.method === 'POST') {
      checkTable();
      if (!['card', 'cash'].includes(body.method)) fail(400, 'Choose card or cash');
      const state = readTable(table);
      if (state.orders.length === 0) fail(409, 'No orders for this table yet');
      state.paymentRequest = { method: body.method, requestedAt: new Date().toISOString() };
      writeTable(table, state);
      return { ok: true, bill: bill(table, rate, state) };
    }
    fail(404, 'Not found');
  };

  document.addEventListener('DOMContentLoaded', () => {
    const banner = document.createElement('div');
    banner.className = 'demo-banner';
    banner.textContent = 'Online demo: orders stay on this device and are not sent to the restaurant.';
    document.body.prepend(banner);
  });
})();
