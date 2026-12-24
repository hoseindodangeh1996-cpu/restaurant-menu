'use strict';

// Reception dashboard: live table status, orders, bills, payment requests, menu availability.
(function () {
  const $ = (id) => document.getElementById(id);
  const PIN_KEY = 'rc-pin';
  const POLL_MS = 5000;
  const STATUS_LABEL = {
    free: 'Free',
    active: 'Active',
    payment_requested: 'Payment requested',
  };
  const ORDER_LABEL = { new: 'New', preparing: 'Preparing', served: 'Served', closed: 'Closed' };

  const state = {
    pin: sessionStorage.getItem(PIN_KEY) || '',
    data: null,
    selected: null,
    view: 'tables',
    lastSignature: '',
    timer: null,
    audio: null,
  };

  const fmt = (n) => `${Number(n || 0).toLocaleString('en-US')} AMD`;

  function el(tag, attrs, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs || {})) {
      if (value === undefined || value === null || value === false) continue;
      if (key === 'class') node.className = value;
      else if (key === 'text') node.textContent = value;
      else if (key === 'on') for (const [ev, fn] of Object.entries(value)) node.addEventListener(ev, fn);
      else node.setAttribute(key, value === true ? '' : String(value));
    }
    for (const child of children.flat()) {
      if (child === undefined || child === null || child === false) continue;
      node.append(child instanceof Node ? child : document.createTextNode(String(child)));
    }
    return node;
  }

  class AuthError extends Error {}

  async function api(path, options = {}) {
    const res = await fetch(`api/reception/${path}`, {
      method: options.method || 'GET',
      headers: {
        'x-reception-pin': state.pin,
        ...(options.body ? { 'content-type': 'application/json' } : {}),
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
    let data = {};
    try {
      data = await res.json();
    } catch {
      // Keep the empty object for non-JSON responses.
    }
    if (res.status === 401) throw new AuthError(data.error || 'Wrong PIN');
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
  }

  function beep() {
    try {
      state.audio = state.audio || new (window.AudioContext || window.webkitAudioContext)();
      const osc = state.audio.createOscillator();
      const gain = state.audio.createGain();
      osc.frequency.value = 880;
      gain.gain.value = 0.08;
      osc.connect(gain).connect(state.audio.destination);
      osc.start();
      osc.stop(state.audio.currentTime + 0.25);
    } catch {
      // Audio is optional.
    }
  }

  function toast(message) {
    const node = el('div', { class: 'toast', role: 'status' }, message);
    document.body.append(node);
    setTimeout(() => node.remove(), 2600);
  }

  function showLogin(message) {
    $('app').hidden = true;
    $('login').hidden = false;
    $('login-error').textContent = message || '';
    clearInterval(state.timer);
  }

  function showApp() {
    $('login').hidden = true;
    $('app').hidden = false;
  }

  // ---------- Tables ----------

  function renderTables() {
    const grid = $('table-grid');
    grid.replaceChildren();
    for (const table of state.data.tables) {
      const cls = ['table-tile', table.status];
      if (state.selected === table.table) cls.push('selected');
      grid.append(
        el(
          'button',
          {
            type: 'button',
            class: cls.join(' '),
            on: {
              click: () => {
                state.selected = table.table;
                renderTables();
                renderDetail();
              },
            },
          },
          el('div', { class: 'num' }, `Table ${table.table}`),
          el('div', { class: 'state' }, STATUS_LABEL[table.status]),
          el('div', { class: 'muted' }, fmt(table.total))
        )
      );
    }
    renderDetail();
  }

  function renderDetail() {
    const panel = $('table-detail');
    const table = state.data.tables.find((t) => t.table === state.selected);
    if (!table) {
      panel.hidden = true;
      return;
    }
    panel.hidden = false;
    panel.replaceChildren();

    panel.append(el('h2', null, `Table ${table.table}`));
    if (table.paymentRequest) {
      const how =
        table.paymentRequest.method === 'card'
          ? 'Card: bring POS terminal'
          : 'Cash: bring receipt & invoice';
      panel.append(
        el(
          'div',
          { class: 'order payment-request' },
          el('strong', null, 'Payment requested'),
          el('div', null, how),
          el('div', null, `Amount: ${fmt(table.paymentRequest.total)}`)
        )
      );
    }

    if (table.orders.length === 0) {
      panel.append(el('p', { class: 'muted' }, 'No orders for this table yet.'));
    }

    for (const order of table.orders) {
      const time = new Date(order.createdAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
      panel.append(
        el(
          'div',
          { class: 'order' },
          el(
            'div',
            { class: 'order-head' },
            el('strong', null, `Order ${time}`),
            el('span', { class: `badge-status ${order.status}` }, ORDER_LABEL[order.status] || order.status),
            el('span', { class: 'muted' }, fmt(order.subtotal))
          ),
          el(
            'ul',
            { class: 'order-items' },
            order.lines.map((l) =>
              el(
                'li',
                null,
                `${l.qty}× ${l.name}${l.variantLabel ? ` (${l.variantLabel})` : ''}`,
                l.note ? el('div', { class: 'muted' }, `Note: ${l.note}`) : null
              )
            )
          ),
          el(
            'div',
            { class: 'btn-row' },
            ['new', 'preparing', 'served'].map((status) =>
              el(
                'button',
                {
                  type: 'button',
                  disabled: order.status === status,
                  on: { click: () => setOrderStatus(order.id, status) },
                },
                ORDER_LABEL[status]
              )
            )
          )
        )
      );
    }

    if (table.lines.length) {
      const billRows = table.lines.map((l) =>
        el(
          'tr',
          null,
          el('td', null, `${l.qty}× ${l.name}${l.variantLabel ? ` (${l.variantLabel})` : ''}`),
          el('td', { class: 'num' }, fmt(l.lineTotal))
        )
      );
      panel.append(
        el('h3', { class: 'mt-16' }, 'Itemized bill'),
        el(
          'table',
          { class: 'items' },
          el('tbody', null, billRows),
          el(
            'tfoot',
            null,
            el('tr', null, el('td', null, 'Subtotal'), el('td', { class: 'num' }, fmt(table.subtotal))),
            el(
              'tr',
              null,
              el('td', null, `Service ${Math.round(table.serviceChargeRate * 100)}%`),
              el('td', { class: 'num' }, fmt(table.serviceCharge))
            ),
            el('tr', null, el('th', null, 'Total'), el('th', { class: 'num' }, fmt(table.total)))
          )
        )
      );
    }

    panel.append(
      el(
        'div',
        { class: 'btn-row mt-14' },
        el(
          'button',
          {
            type: 'button',
            class: 'danger',
            disabled: table.orders.length === 0,
            on: { click: () => closeTable(table.table) },
          },
          'Close table (paid)'
        )
      )
    );
  }

  async function setOrderStatus(id, status) {
    try {
      await api(`orders/${encodeURIComponent(id)}/status`, { method: 'POST', body: { status } });
      await refresh();
    } catch (err) {
      toast(err.message);
    }
  }

  async function closeTable(table) {
    if (!window.confirm(`Close table ${table}? This clears its orders from the active list.`)) return;
    try {
      await api(`tables/${table}/close`, { method: 'POST' });
      state.selected = null;
      await refresh();
    } catch (err) {
      toast(err.message);
    }
  }

  // ---------- Menu availability ----------

  function renderMenuAdmin() {
    const root = $('menu-admin');
    root.replaceChildren(el('h2', null, 'Menu & availability'), el('p', { class: 'muted' }, 'Turn items off when out of stock. Prices change immediately for new orders.'));

    const byCategory = new Map();
    for (const item of state.data.items) {
      if (!byCategory.has(item.category)) byCategory.set(item.category, []);
      byCategory.get(item.category).push(item);
    }

    for (const [category, items] of byCategory) {
      const rows = items.map((item) => {
        const toggle = el('input', {
          type: 'checkbox',
          ...(item.available ? { checked: true } : {}),
        });
        toggle.addEventListener('change', () => saveItem(item.id, { available: toggle.checked }));

        let priceCell;
        if (item.editablePrice) {
          const input = el('input', { type: 'number', min: 0, step: 500, class: 'price-input', value: item.price });
          input.addEventListener('change', () => {
            const value = Number(input.value);
            if (!Number.isInteger(value) || value < 0) {
              toast('Enter a whole number');
              input.value = item.price;
              return;
            }
            saveItem(item.id, { price: value });
          });
          priceCell = el('td', { class: 'num' }, input);
        } else {
          priceCell = el('td', { class: 'num muted' }, 'sizes in menu.json');
        }

        return el(
          'tr',
          null,
          el('td', null, item.name),
          priceCell,
          el('td', { class: 'num' }, el('label', { class: 'check' }, toggle, item.available ? 'On' : 'Off'))
        );
      });

      root.append(
        el('h3', { class: 'cat-title' }, category),
        el(
          'table',
          { class: 'items' },
          el('thead', null, el('tr', null, el('th', null, 'Item'), el('th', { class: 'num' }, 'Price (AMD)'), el('th', { class: 'num' }, 'Available'))),
          el('tbody', null, rows)
        )
      );
    }
  }

  async function saveItem(id, patch) {
    try {
      await api(`items/${encodeURIComponent(id)}`, { method: 'PATCH', body: patch });
      toast('Saved');
      await refresh();
    } catch (err) {
      toast(err.message);
    }
  }

  // ---------- Activity log (for debugging) ----------

  const LOG_LABEL = {
    order: 'New order',
    rejected: 'Order rejected',
    payment: 'Payment request',
    status: 'Status changed',
    close: 'Table closed',
    item: 'Item changed',
    telegram: 'Telegram alert',
  };

  function describeEvent(e) {
    switch (e.type) {
      case 'order':
        return `Table ${e.table}, ${e.lines} line(s), subtotal ${fmt(e.subtotal)}`;
      case 'rejected':
        return `Table ${e.table}: ${e.reason}`;
      case 'payment':
        return `Table ${e.table}, ${e.method}, total ${fmt(e.total)}`;
      case 'status':
        return `Table ${e.table}, order ${e.orderId} → ${e.status}`;
      case 'close':
        return `Table ${e.table}`;
      case 'item':
        return `${e.itemId}${e.available !== undefined ? `, available=${e.available}` : ''}${e.price !== undefined ? `, price=${e.price}` : ''}`;
      case 'telegram':
        return `${e.kind} for table ${e.table}: ${e.sent ? 'sent' : `NOT sent (${e.reason})`}`;
      default:
        return '';
    }
  }

  function renderLog() {
    const root = $('log-panel');
    root.replaceChildren();
    const tg = state.data.telegram && state.data.telegram.configured;
    root.append(
      el('h2', null, 'Activity log'),
      el(
        'p',
        { class: tg ? 'muted' : 'error-text' },
        tg
          ? 'Telegram is configured.'
          : 'Telegram is NOT configured: alerts only appear here and in the server log.'
      )
    );
    const events = state.data.events || [];
    if (events.length === 0) {
      root.append(el('p', { class: 'muted' }, 'No events yet since the server started.'));
      return;
    }
    root.append(
      el(
        'table',
        { class: 'items' },
        el('thead', null, el('tr', null, el('th', null, 'Time'), el('th', null, 'Event'), el('th', null, 'Details'))),
        el(
          'tbody',
          null,
          events.map((e) =>
            el(
              'tr',
              { class: e.type === 'rejected' || (e.type === 'telegram' && !e.sent) ? 'log-bad' : '' },
              el('td', null, new Date(e.at).toLocaleTimeString('en-GB')),
              el('td', null, LOG_LABEL[e.type] || e.type),
              el('td', null, describeEvent(e))
            )
          )
        )
      )
    );
  }

  // ---------- Print QR sheet ----------

  async function printQrSheet() {
    try {
      const res = await fetch('api/reception/qr-sheet', { headers: { 'x-reception-pin': state.pin } });
      if (!res.ok) throw new Error(`Could not build the sheet (${res.status})`);
      const html = await res.text();
      const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
      window.open(url, '_blank', 'noopener');
    } catch (err) {
      toast(err.message);
    }
  }

  // ---------- Refresh loop ----------

  function openItemCount(data) {
    return data.tables.reduce(
      (n, t) => n + t.orders.filter((o) => o.status === 'new').length + (t.paymentRequest ? 1 : 0),
      0
    );
  }

  // Polling re-renders only the tables view; the menu view is left alone so typing is not lost.
  async function refresh(opts = {}) {
    try {
      const data = await api('state');
      const before = state.data ? openItemCount(state.data) : 0;
      state.data = data;
      $('rc-title').textContent = `${data.restaurant} · Reception`;
      $('rc-updated').textContent = `Updated ${new Date().toLocaleTimeString('en-GB')}`;
      if (state.data && openItemCount(data) > before) beep();
      if (state.view === 'tables') renderTables();
      else if (state.view === 'log') renderLog();
      else if (opts.renderMenu) renderMenuAdmin();
      showApp();
    } catch (err) {
      if (err instanceof AuthError) {
        sessionStorage.removeItem(PIN_KEY);
        state.pin = '';
        showLogin(err.message);
      } else {
        $('rc-updated').textContent = 'Connection problem. Retrying…';
      }
    }
  }

  function startPolling() {
    clearInterval(state.timer);
    state.timer = setInterval(() => {
      if (document.visibilityState === 'visible') refresh();
    }, POLL_MS);
  }

  // ---------- Events ----------

  $('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    state.pin = $('pin').value.trim();
    $('login-error').textContent = '';
    try {
      await api('state');
      sessionStorage.setItem(PIN_KEY, state.pin);
      await refresh();
      startPolling();
    } catch (err) {
      state.pin = '';
      $('login-error').textContent = err instanceof AuthError ? 'Wrong PIN' : err.message;
    }
  });

  document.querySelectorAll('[data-view]').forEach((btn) =>
    btn.addEventListener('click', () => {
      state.view = btn.dataset.view;
      document.querySelectorAll('[data-view]').forEach((b) => b.classList.toggle('active', b === btn));
      $('view-tables').hidden = state.view !== 'tables';
      $('view-menu').hidden = state.view !== 'menu';
      $('view-log').hidden = state.view !== 'log';
      if (state.view === 'menu' && state.data) renderMenuAdmin();
      if (state.view === 'tables' && state.data) renderTables();
      if (state.view === 'log' && state.data) renderLog();
    })
  );

  $('rc-print').addEventListener('click', printQrSheet);
  $('rc-logout').addEventListener('click', () => {
    sessionStorage.removeItem(PIN_KEY);
    state.pin = '';
    showLogin('');
  });

  if (state.pin) {
    refresh().then(startPolling);
  } else {
    showLogin('');
  }
})();
