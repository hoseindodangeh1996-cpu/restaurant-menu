'use strict';

const QRCode = require('qrcode');

function withTrailingSlash(url) {
  return url.endsWith('/') ? url : `${url}/`;
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Builds one link per table: <base>/?table=N&t=<signature>
function buildTableLinks({ baseUrl, tableCount, signer }) {
  const base = withTrailingSlash(baseUrl);
  const links = [];
  for (let table = 1; table <= tableCount; table += 1) {
    const token = signer.sign(table);
    links.push({ table, url: `${base}?table=${table}&t=${token}` });
  }
  return links;
}

async function renderQrSvg(url) {
  return QRCode.toString(url, { type: 'svg', margin: 1, width: 240, errorCorrectionLevel: 'M' });
}

// Printable A4 sheet: one QR per table, big table number, URL underneath.
async function renderQrSheetHtml({ links, restaurantName }) {
  const cards = [];
  for (const { table, url } of links) {
    const svg = await renderQrSvg(url);
    cards.push(
      `<section class="card"><h2>Table ${table}</h2><div class="qr">${svg}</div>` +
        `<p class="hint">Scan to order</p><p class="url">${escapeHtml(url)}</p></section>`
    );
  }
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<title>${escapeHtml(restaurantName)} – Table QR codes</title>
<style>
  body { font-family: system-ui, sans-serif; margin: 12mm; color: #111; }
  h1 { font-size: 16px; margin: 0 0 8px; }
  .grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8mm; }
  .card { border: 1px solid #999; border-radius: 6px; padding: 6mm; text-align: center; break-inside: avoid; }
  .card h2 { margin: 0 0 4mm; font-size: 22px; }
  .qr svg { width: 60mm; height: 60mm; }
  .hint { margin: 3mm 0 0; font-size: 12px; color: #444; }
  .url { margin: 2mm 0 0; font-size: 9px; color: #777; word-break: break-all; }
  @media print { h1 { display: none; } }
</style></head>
<body>
<h1>${escapeHtml(restaurantName)} – table QR codes</h1>
<div class="grid">${cards.join('\n')}</div>
</body></html>`;
}

module.exports = {
  buildTableLinks,
  renderQrSvg,
  renderQrSheetHtml,
  withTrailingSlash,
  escapeHtml,
};
