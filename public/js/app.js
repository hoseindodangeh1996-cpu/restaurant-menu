'use strict';

// Guest-facing menu: table lock, language switch, cart, order submit, bill and payment requests.
// Prices shown here are for display only. The server recalculates everything.
(function () {
  const $ = (id) => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  const tableParam = params.get('table') || '';
  const tokenParam = params.get('t') || '';
  const LANG_KEY = 'menu:lang';
  const SUPPORTED = ['fa', 'en', 'hy', 'ar', 'ru'];
  const RTL = ['fa', 'ar'];

  const state = {
    config: null,
    table: null,
    lang: 'en',
    menu: null,
    itemIndex: new Map(),
    activeGroup: null,
    cart: [],
  };

  // Inline SVG icons (no emoji). Paths use a 24x24 grid, stroked.
  const ICONS = {
    minus: 'M5 12h14',
    plus: 'M12 5v14M5 12h14',
    trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
    bag: 'M6 7h12l-1 13H7L6 7zM9 7a3 3 0 0 1 6 0',
    cart: 'M6 7h12l-1 13H7L6 7zM9 7a3 3 0 0 1 6 0',
    home: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
    bill: 'M7 3h10v18l-2-1.5L13 21l-2-1.5L9 21l-2-1.5L5 21V3zM9 8h6M9 12h6',
    plate: 'M4 14h16M6 14a6 6 0 0 1 12 0M12 5v3',
    bowl: 'M4 11h16a8 8 0 0 1-16 0zM9 7c0-1 1-2 1-3M13 7c0-1 1-2 1-3',
    cup: 'M5 8h11v6a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5V8zM16 10h2a2 2 0 0 1 0 4h-2M8 4c0 1 1 1 1 2M12 4c0 1 1 1 1 2',
    glass: 'M7 3h10l-1 8a4 4 0 0 1-8 0L7 3zM12 15v6M9 21h6',
  };
  const GROUP_ICONS = { main: 'plate', starters: 'bowl', drinks: 'cup', alcohol: 'glass' };
  function icon(name, size) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', size || 18);
    svg.setAttribute('height', size || 18);
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', ICONS[name]);
    svg.append(path);
    return svg;
  }

  const t = (key) => tr(state.lang, key);
  const fmt = (n) => `${Number(n).toLocaleString('en-US')} AMD`;
  const tableQuery = () => `table=${encodeURIComponent(state.table)}&t=${encodeURIComponent(tokenParam)}`;

  // Small DOM helper. Text is always set with textContent, never innerHTML.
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

  async function api(path, options = {}) {
    // The static GitHub Pages demo replaces the server with local data (see js/demo.js).
    if (window.demoApi) return window.demoApi(path, options);
    const res = await fetch(path, {
      method: options.method || 'GET',
      headers: options.body ? { 'content-type': 'application/json' } : {},
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
    let data = {};
    try {
      data = await res.json();
    } catch {
      // Non-JSON response: keep the empty object.
    }
    if (!res.ok) {
      const err = new Error(data.error || t('sendError'));
      err.status = res.status;
      throw err;
    }
    return data;
  }

  function showNotice(message) {
    const box = $('notice');
    box.textContent = message;
    box.hidden = !message;
  }

  let toastTimer = null;
  function showToast(message) {
    const box = $('toast');
    box.textContent = message;
    box.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (box.hidden = true), 2400);
  }

  function applyLanguage(lang) {
    state.lang = SUPPORTED.includes(lang) ? lang : 'en';
    document.documentElement.lang = state.lang;
    document.documentElement.dir = RTL.includes(state.lang) ? 'rtl' : 'ltr';
    localStorage.setItem(LANG_KEY, state.lang);
    $('lang').value = state.lang;
    applyStaticText();
  }

  function applyStaticText() {
    $('cart-title').textContent = t('yourOrder');
    $('cart-bar-label').textContent = t('yourOrder');
    $('bill-title').textContent = t('bill');
    $('submit-order').textContent = t('submit');
    $('go-bill').textContent = t('viewBill');
    $('pay-card').textContent = t('payCard');
    $('pay-cash').textContent = t('payCash');
    $('pay-card-hint').textContent = t('payCardHint');
    $('pay-cash-hint').textContent = t('payCashHint');
    $('lang-label').textContent = t('lang');
    $('nav-top-label').textContent = t('navMenu');
    $('nav-cart-label').textContent = t('yourOrder');
    $('nav-bill-label').textContent = t('navBill');
    $('footnote').textContent = t('serviceNote');
    document.querySelectorAll('[data-close]').forEach((b) => (b.textContent = t('close')));
    if (state.table) $('table-badge').textContent = `${t('table')} ${state.table}`;
  }

  // ---------- Cart ----------

  function validLine(l) {
    return (
      l &&
      typeof l.id === 'string' &&
      typeof l.variant === 'string' &&
      typeof l.note === 'string' &&
      l.note.length <= 140 &&
      Number.isInteger(l.qty) &&
      l.qty >= 1 &&
      l.qty <= 20
    );
  }

  function loadCart() {
    try {
      const saved = JSON.parse(localStorage.getItem(`cart:${state.table}`) || '[]');
      return Array.isArray(saved) ? saved.filter(validLine).slice(0, 40) : [];
    } catch {
      return [];
    }
  }

  function saveCart() {
    localStorage.setItem(`cart:${state.table}`, JSON.stringify(state.cart));
  }

  const lineKey = (l) => `${l.id}|${l.variant}|${l.note}`;

  function addToCart(line) {
    const existing = state.cart.find((l) => lineKey(l) === lineKey(line));
    if (existing) existing.qty = Math.min(20, existing.qty + line.qty);
    else state.cart.push(line);
    saveCart();
    renderCartBar();
  }

  function unitPriceOf(line) {
    const entry = state.itemIndex.get(line.id);
    if (!entry) return null;
    const item = entry.item;
    if (line.variant === 'default') return item.price;
    if (line.variant === 'khorak') return item.khorakPrice;
    const size = item.sizes.find((s) => s.id === line.variant);
    return size ? size.price : null;
  }

  function variantLabelOf(line) {
    const entry = state.itemIndex.get(line.id);
    if (!entry) return '';
    if (line.variant === 'khorak') return t('khorak');
    const size = entry.item.sizes.find((s) => s.id === line.variant);
    return size ? size.label : '';
  }

  // Service is charged once on the table bill, not on each order or cart.
  function cartTotals() {
    const subtotal = state.cart.reduce((sum, l) => sum + (unitPriceOf(l) || 0) * l.qty, 0);
    return { subtotal, rate: state.config.serviceChargeRate };
  }

  function renderCartBar() {
    const count = state.cart.reduce((sum, l) => sum + l.qty, 0);
    $('open-cart').hidden = count === 0;
    $('cart-count').textContent = String(count);
    $('cart-bar-total').textContent = fmt(cartTotals().subtotal);
  }

  function stepper(value, onChange) {
    const out = el('span', { class: 'qty-val', 'aria-live': 'polite' }, String(value));
    const minus = el('button', { type: 'button', class: 'step', 'aria-label': '−' }, icon('minus'));
    const plus = el('button', { type: 'button', class: 'step', 'aria-label': '+' }, icon('plus'));
    let current = value;
    minus.addEventListener('click', () => {
      current = Math.max(1, current - 1);
      out.textContent = String(current);
      onChange(current);
    });
    plus.addEventListener('click', () => {
      current = Math.min(20, current + 1);
      out.textContent = String(current);
      onChange(current);
    });
    return { node: el('div', { class: 'stepper' }, minus, out, plus), get value() { return current; } };
  }

  function renderCart() {
    const lines = $('cart-lines');
    lines.replaceChildren();
    if (state.cart.length === 0) {
      lines.append(el('p', { class: 'hint' }, t('cartEmpty')));
    }
    state.cart.forEach((line, index) => {
      const entry = state.itemIndex.get(line.id);
      const name = entry ? entry.item.name : line.id;
      const label = variantLabelOf(line);
      const unit = unitPriceOf(line) || 0;
      const qtyControl = stepper(line.qty, (q) => {
        state.cart[index].qty = q;
        saveCart();
        renderCart();
        renderCartBar();
      });
      lines.append(
        el(
          'div',
          { class: 'cart-line' },
          el(
            'div',
            { class: 'cart-line-main' },
            el('strong', null, name),
            label ? el('span', { class: 'muted' }, ` · ${label}`) : null,
            el('div', { class: 'muted' }, `${fmt(unit)} × ${line.qty} = ${fmt(unit * line.qty)}`),
            line.note ? el('div', { class: 'muted note-text' }, line.note) : null
          ),
          el(
            'div',
            { class: 'cart-line-actions' },
            qtyControl.node,
            el(
              'button',
              {
                type: 'button',
                class: 'ghost small',
                on: {
                  click: () => {
                    state.cart.splice(index, 1);
                    saveCart();
                    renderCart();
                    renderCartBar();
                  },
                },
              },
              icon('trash', 16),
              ` ${t('remove')}`
            )
          )
        )
      );
    });

    const totals = cartTotals();
    $('cart-totals').replaceChildren(
      el('dt', null, t('subtotal')),
      el('dd', null, fmt(totals.subtotal)),
      el('dt', { class: 'grand' }, t('subtotal')),
      el('dd', { class: 'grand' }, fmt(totals.subtotal))
    );
    $('submit-order').disabled = state.cart.length === 0;
    $('cart-hint').textContent = state.cart.length ? t('serviceOnce') : '';
  }

  async function submitOrder() {
    if (state.cart.length === 0) return;
    const button = $('submit-order');
    button.disabled = true;
    button.textContent = t('submitting');
    try {
      const items = state.cart.map(({ id, variant, qty, note }) => ({ id, variant, qty, note }));
      const res = await api('api/orders', {
        method: 'POST',
        body: { table: state.table, t: tokenParam, items },
      });
      state.cart = [];
      saveCart();
      renderCart();
      renderCartBar();
      closeSheets();
      showToast(t('sent'));
      renderBill(res.bill);
      openSheet('bill-sheet');
    } catch (err) {
      showToast(err.message || t('sendError'));
    } finally {
      button.textContent = t('submit');
      button.disabled = state.cart.length === 0;
    }
  }

  // ---------- Bill and payment ----------

  function renderBill(bill) {
    const lines = $('bill-lines');
    lines.replaceChildren();
    if (!bill.lines || bill.lines.length === 0) {
      lines.append(el('p', { class: 'hint' }, t('noBill')));
    }
    for (const l of bill.lines || []) {
      lines.append(
        el(
          'div',
          { class: 'bill-line' },
          el(
            'div',
            null,
            el('strong', null, `${l.qty}× ${l.name}`),
            l.variantLabel ? el('span', { class: 'muted' }, ` · ${l.variantLabel}`) : null,
            l.note ? el('div', { class: 'muted note-text' }, l.note) : null
          ),
          el('span', null, fmt(l.lineTotal))
        )
      );
    }
    $('bill-totals').replaceChildren(
      el('dt', null, t('subtotal')),
      el('dd', null, fmt(bill.subtotal)),
      el('dt', null, `${t('service')} ${Math.round(bill.serviceChargeRate * 100)}%`),
      el('dd', null, fmt(bill.serviceCharge)),
      el('dt', { class: 'grand' }, t('total')),
      el('dd', { class: 'grand' }, fmt(bill.total))
    );

    const requested = Boolean(bill.paymentRequest);
    const hasItems = (bill.lines || []).length > 0;
    $('bill-status').textContent = requested ? t('requested') : '';
    $('pay-actions').hidden = !hasItems;
    $('pay-card').disabled = requested;
    $('pay-cash').disabled = requested;
  }

  async function loadBill() {
    try {
      renderBill(await api(`api/bill?${tableQuery()}`));
    } catch (err) {
      showToast(err.message || t('loadError'));
    }
  }

  async function requestPayment(method) {
    try {
      const res = await api('api/bill/request', {
        method: 'POST',
        body: { table: state.table, t: tokenParam, method },
      });
      renderBill(res.bill);
    } catch (err) {
      showToast(err.message || t('sendError'));
    }
  }

  // ---------- Menu ----------

  function renderTabs() {
    const tabs = $('tabs');
    tabs.replaceChildren();
    for (const group of state.menu.groups) {
      const active = group.id === state.activeGroup;
      tabs.append(
        el(
          'button',
          {
            type: 'button',
            class: active ? 'group-tab active' : 'group-tab',
            'aria-pressed': active ? 'true' : 'false',
            on: {
              click: () => {
                state.activeGroup = group.id;
                renderMenu();
                window.scrollTo({ top: 0, behavior: 'smooth' });
              },
            },
          },
          icon(GROUP_ICONS[group.id] || 'plate', 26),
          el('span', null, group.name)
        )
      );
    }
  }

  function renderMenu() {
    const group = state.menu.groups.find((g) => g.id === state.activeGroup) || state.menu.groups[0];
    state.activeGroup = group.id;
    renderTabs();
    const root = $('menu');
    root.replaceChildren();
    for (const cat of group.categories) {
      root.append(
        el(
          'section',
          { class: 'category', id: `cat-${cat.id}` },
          el(
            'h2',
            { class: 'category-title' },
            cat.name,
            cat.halal ? el('span', { class: 'tag halal' }, t('halal')) : null,
            cat.ageNotice ? el('span', { class: 'tag age' }, t('ageNotice')) : null
          ),
          el('div', { class: 'list' }, cat.items.map(renderItem))
        )
      );
    }
  }

  // Row card: text and options on one side, photo on the other (photo omitted when there is none).
  function renderItem(item) {
    let variant = 'default';
    const qty = stepper(1, () => {});
    const noteInput = el('input', { type: 'text', maxlength: 140, class: 'note-input', placeholder: t('note') });
    const sizeSelect = item.sizes.length
      ? el(
          'select',
          { class: 'size', 'aria-label': t('size') },
          item.sizes.map((s) => el('option', { value: s.id }, `${s.label} · ${fmt(s.price)}`))
        )
      : null;
    const khorakBox = item.khorakPrice != null ? el('input', { type: 'checkbox' }) : null;

    const priceText = item.sizes.length
      ? `${fmt(Math.min(...item.sizes.map((s) => s.price)))}+`
      : fmt(item.price);

    const addButton = el(
      'button',
      {
        type: 'button',
        class: 'primary small',
        disabled: !item.available,
        on: {
          click: () => {
            let chosen = 'default';
            if (sizeSelect) chosen = sizeSelect.value;
            else if (khorakBox && khorakBox.checked) chosen = 'khorak';
            addToCart({ id: item.id, variant: chosen, qty: qty.value, note: noteInput.value.trim().slice(0, 140) });
            showToast(`${t('added')}: ${item.name}`);
          },
        },
      },
      item.available ? t('add') : t('outOfStock')
    );

    const thumb = item.image ? el('img', { class: 'thumb', src: item.image, alt: '', loading: 'lazy' }) : null;
    if (thumb) thumb.addEventListener('error', () => thumb.remove(), { once: true });

    return el(
      'article',
      { class: item.available ? 'item' : 'item unavailable' },
      el(
        'div',
        { class: 'item-body' },
        el('h3', { class: 'item-name' }, item.name),
        el('span', { class: 'price-pill' }, priceText),
        el(
          'div',
          { class: 'item-options' },
          sizeSelect,
          khorakBox ? el('label', { class: 'check' }, khorakBox, ` ${t('khorak')} · ${fmt(item.khorakPrice)}`) : null,
          el('details', { class: 'note' }, el('summary', null, t('note')), noteInput)
        ),
        el('div', { class: 'add-row' }, qty.node, addButton)
      ),
      thumb
    );
  }

  async function loadMenu() {
    const data = await api(`api/menu?lang=${encodeURIComponent(state.lang)}`);
    state.menu = data;
    state.itemIndex = new Map();
    for (const group of data.groups) {
      for (const cat of group.categories) {
        for (const item of cat.items) state.itemIndex.set(item.id, { item, category: cat });
      }
    }
    if (!state.activeGroup || !data.groups.some((g) => g.id === state.activeGroup)) {
      state.activeGroup = data.groups[0] ? data.groups[0].id : null;
    }
    $('loading').hidden = true;
    renderMenu();
    renderCart();
    renderCartBar();
  }

  // ---------- Sheets ----------

  function openSheet(id) {
    $(id).hidden = false;
    document.body.classList.add('sheet-open');
  }

  function closeSheets() {
    document.querySelectorAll('.sheet').forEach((s) => (s.hidden = true));
    document.body.classList.remove('sheet-open');
  }

  // ---------- Start ----------

  async function start() {
    const saved = localStorage.getItem(LANG_KEY);
    applyLanguage(saved || 'en');

    try {
      state.config = await api('api/config');
    } catch {
      $('loading').textContent = t('loadError');
      return;
    }
    $('restaurant-name').textContent = state.config.restaurant;
    document.title = state.config.restaurant;

    if (!/^\d+$/.test(tableParam)) {
      $('loading').textContent = t('invalidLink');
      return;
    }
    state.table = Number(tableParam);

    try {
      await api(`api/table/check?${tableQuery()}`);
    } catch (err) {
      $('loading').textContent = err.status === 403 || err.status === 400 ? t('invalidLink') : t('loadError');
      return;
    }

    $('table-badge').textContent = `${t('table')} ${state.table}`;
    $('table-badge').hidden = false;
    state.cart = loadCart();
    $('footnote').textContent = t('serviceNote');

    try {
      await loadMenu();
    } catch {
      $('loading').textContent = t('loadError');
    }
  }

  // ---------- Events ----------

  // Some mobile browsers fire 'change' only when the picker loses focus, so handle 'input' too.
  async function onLanguagePick(value) {
    if (value === state.lang) return;
    applyLanguage(value);
    try {
      await loadMenu();
    } catch (err) {
      console.error('Language switch failed:', err);
      showNotice(t('loadError'));
    }
  }
  $('lang').addEventListener('input', (e) => onLanguagePick(e.target.value));
  $('lang').addEventListener('change', (e) => onLanguagePick(e.target.value));
  $('nav-top').addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
  $('nav-cart').addEventListener('click', () => {
    renderCart();
    openSheet('cart-sheet');
  });
  $('nav-bill').addEventListener('click', () => {
    closeSheets();
    loadBill();
    openSheet('bill-sheet');
  });
  $('open-cart').addEventListener('click', () => {
    renderCart();
    openSheet('cart-sheet');
  });
  $('submit-order').addEventListener('click', submitOrder);
  $('go-bill').addEventListener('click', () => {
    closeSheets();
    loadBill();
    openSheet('bill-sheet');
  });
  $('pay-card').addEventListener('click', () => requestPayment('card'));
  $('pay-cash').addEventListener('click', () => requestPayment('cash'));
  document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', closeSheets));
  document.querySelectorAll('.sheet').forEach((s) =>
    s.addEventListener('click', (e) => {
      if (e.target === s) closeSheets();
    })
  );
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeSheets();
  });

  // Hero photo is optional: drop the block if the file is missing (no inline handlers under CSP).
  const heroImg = document.querySelector('.hero img');
  if (heroImg) heroImg.addEventListener('error', () => heroImg.closest('.hero').remove());

  start();
})();
