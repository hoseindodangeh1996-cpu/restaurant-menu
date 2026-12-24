'use strict';

// Menu logic: localisation, price resolution and bill totals.
// All prices are integers in AMD. The server is the only source of truth for prices.

function localize(obj, lang, fallback = 'en') {
  if (!obj) return '';
  return obj[lang] || obj[fallback] || Object.values(obj)[0] || '';
}

function sanitizeNote(value) {
  if (typeof value !== 'string') return '';
  // Strip control characters, collapse whitespace, cap length.
  return value
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 140);
}

function buildMenuIndex(menu) {
  return new Map(menu.items.map((item) => [item.id, item]));
}

// Public view for one language. Item overrides (availability, base price) come from db.json.
function buildMenuView(menu, overrides, lang, hasPhoto = () => false) {
  const groups = menu.groups.map((g) => ({
    id: g.id,
    name: localize(g.name, lang),
    categories: [],
  }));
  const groupById = new Map(groups.map((g) => [g.id, g]));
  const categoryViews = new Map();

  for (const cat of menu.categories) {
    const view = {
      id: cat.id,
      name: localize(cat.name, lang),
      halal: Boolean(cat.halal),
      ageNotice: Boolean(cat.ageNotice),
      items: [],
    };
    categoryViews.set(cat.id, view);
    groupById.get(cat.group)?.categories.push(view);
  }

  for (const item of menu.items) {
    const ov = overrides[item.id] || {};
    const view = categoryViews.get(item.category);
    if (!view) continue;
    view.items.push({
      id: item.id,
      name: localize(item.name, lang),
      price: item.sizes ? null : typeof ov.price === 'number' ? ov.price : item.price,
      sizes: (item.sizes || []).map((s) => ({
        id: s.id,
        label: localize(s.label, lang),
        price: s.price,
      })),
      khorakPrice: item.khorak && item.khorak.price != null ? item.khorak.price : null,
      available: ov.available !== false,
      image: hasPhoto(item.id) ? `img/menu/${item.id}.jpg` : null,
    });
  }

  return { groups: groups.filter((g) => g.categories.some((c) => c.items.length > 0)) };
}

// Turn the guest's cart lines into priced lines. Returns { lines } or { error }.
function resolveLines(menuIndex, overrides, rawLines) {
  if (!Array.isArray(rawLines) || rawLines.length === 0) {
    return { error: 'Cart is empty' };
  }
  if (rawLines.length > 40) {
    return { error: 'Too many items in one order' };
  }

  const lines = [];
  for (const raw of rawLines) {
    const item = menuIndex.get(raw && raw.id);
    if (!item) return { error: 'Unknown menu item' };

    const name = localize(item.name, 'en');
    const ov = overrides[item.id] || {};
    if (ov.available === false) return { error: `${name} is not available right now` };

    const qty = raw.qty;
    if (!Number.isInteger(qty) || qty < 1 || qty > 20) {
      return { error: `Invalid quantity for ${name}` };
    }

    const variant = typeof raw.variant === 'string' && raw.variant ? raw.variant : 'default';
    let unitPrice;
    let variantLabel = '';

    if (item.sizes && item.sizes.length) {
      const size = item.sizes.find((s) => s.id === variant);
      if (!size) return { error: `Choose a size for ${name}` };
      unitPrice = size.price;
      variantLabel = localize(size.label, 'en');
    } else if (variant === 'khorak') {
      if (!item.khorak || item.khorak.price == null) {
        return { error: `Khorak is not available for ${name}` };
      }
      unitPrice = item.khorak.price;
      variantLabel = 'Khorak';
    } else if (variant === 'default') {
      unitPrice = typeof ov.price === 'number' ? ov.price : item.price;
    } else {
      return { error: `Invalid option for ${name}` };
    }

    lines.push({
      itemId: item.id,
      name,
      variant,
      variantLabel,
      qty,
      unitPrice,
      lineTotal: unitPrice * qty,
      note: sanitizeNote(raw.note),
    });
  }
  return { lines };
}

function computeBill(lines, serviceChargeRate) {
  const subtotal = lines.reduce((sum, l) => sum + l.lineTotal, 0);
  const serviceCharge = Math.round(subtotal * serviceChargeRate);
  return { subtotal, serviceCharge, total: subtotal + serviceCharge };
}

module.exports = {
  localize,
  sanitizeNote,
  buildMenuIndex,
  buildMenuView,
  resolveLines,
  computeBill,
};
