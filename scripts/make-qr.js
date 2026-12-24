'use strict';

// Creates one PNG per table plus a printable sheet.
// Usage: node scripts/make-qr.js
// Needs the same .env values as the server (PUBLIC_BASE_URL, TABLE_TOKEN_SECRET).

const fs = require('node:fs');
const path = require('node:path');
const QRCode = require('qrcode');

try {
  process.loadEnvFile(path.join(__dirname, '..', '.env'));
} catch {
  // Fine if the variables are already in the environment.
}

const { makeTableSigner } = require('../lib/tokens');
const { buildTableLinks, renderQrSheetHtml } = require('../lib/qr');

const settings = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'settings.json'), 'utf8'));

async function main() {
  const baseUrl = process.env.PUBLIC_BASE_URL;
  const secret = process.env.TABLE_TOKEN_SECRET;
  if (!baseUrl) throw new Error('PUBLIC_BASE_URL is not set (for example https://menu.example.com/)');
  if (!secret) throw new Error('TABLE_TOKEN_SECRET is not set');

  const outDir = path.join(__dirname, '..', 'output', 'qr');
  fs.mkdirSync(outDir, { recursive: true });

  const links = buildTableLinks({ baseUrl, tableCount: settings.tableCount, signer: makeTableSigner(secret) });
  for (const { table, url } of links) {
    await QRCode.toFile(path.join(outDir, `table-${table}.png`), url, {
      width: 800,
      margin: 2,
      errorCorrectionLevel: 'M',
    });
    console.log(`Table ${table}: ${url}`);
  }

  const html = await renderQrSheetHtml({ links, restaurantName: settings.restaurant.name });
  fs.writeFileSync(path.join(outDir, 'print-sheet.html'), html, 'utf8');
  console.log(`\nSaved PNG files and print-sheet.html to ${outDir}`);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
