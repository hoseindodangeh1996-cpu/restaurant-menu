'use strict';

// Builds a static demo of the guest menu for GitHub Pages into output/pages.
// It uses the same menu code as the server. Orders are kept in the browser only,
// the reception dashboard and the QR tokens are NOT included.
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'output', 'pages');
const { buildMenuView } = require('../lib/menu');

const settings = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'settings.json'), 'utf8'));
const menu = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'menu.json'), 'utf8'));

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const from = path.join(src, entry.name);
    const to = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDir(from, to);
    else fs.copyFileSync(from, to);
  }
}

fs.rmSync(OUT, { recursive: true, force: true });
copyDir(path.join(ROOT, 'public'), OUT);

// The reception dashboard needs the server, so it is not part of the demo.
fs.rmSync(path.join(OUT, 'reception.html'));
fs.rmSync(path.join(OUT, 'js', 'reception.js'));

// Demo data generated from the real menu code (no overrides: nothing is sold out).
const demoDir = path.join(OUT, 'demo');
fs.mkdirSync(demoDir, { recursive: true });
fs.writeFileSync(
  path.join(demoDir, 'config.json'),
  JSON.stringify(
    {
      restaurant: settings.restaurant.name,
      currency: settings.restaurant.currency,
      serviceChargeRate: settings.serviceChargeRate,
      tableCount: settings.tableCount,
      languages: settings.languages,
      rtlLanguages: settings.rtlLanguages,
      defaultLanguage: settings.defaultLanguage,
      requireTableToken: false,
    },
    null,
    2
  )
);
// Photos for the demo: food only (main + starters groups), and skip photos too small to look good.
const TOO_SMALL = new Set(['plain-yogurt', 'yogurt-cucumber', 'shallot-yogurt']);
const foodIds = new Set();
for (const item of menu.items) {
  const category = menu.categories.find((c) => c.id === item.category);
  if (category && ['main', 'starters'].includes(category.group)) foodIds.add(item.id);
}
const photoIds = new Set([...foodIds].filter((id) => !TOO_SMALL.has(id) && fs.existsSync(path.join(ROOT, 'public', 'img', 'menu', `${id}.jpg`))));
const hasPhoto = (id) => photoIds.has(id);
// Remove copied photos that the demo does not use.
for (const file of fs.readdirSync(path.join(OUT, 'img', 'menu'))) {
  if (!photoIds.has(path.basename(file, '.jpg'))) fs.rmSync(path.join(OUT, 'img', 'menu', file));
}
console.log(`Food photos in demo: ${photoIds.size}`);

for (const lang of settings.languages) {
  const view = buildMenuView(menu, {}, lang, hasPhoto);
  fs.writeFileSync(path.join(demoDir, `menu-${lang}.json`), JSON.stringify({ lang, ...view }));
}



// Load the demo layer before the app script, and add a banner style.
const indexPath = path.join(OUT, 'index.html');
let html = fs.readFileSync(indexPath, 'utf8');
html = html.replace('  <script src="js/i18n.js"></script>', '  <script src="js/demo.js"></script>\n  <script src="js/i18n.js"></script>');
fs.writeFileSync(indexPath, html);
fs.appendFileSync(path.join(OUT, 'css', 'menu.css'), `
.demo-banner {
  position: sticky; top: 0; z-index: 50; background: #111; color: #fff;
  font-size: 12.5px; text-align: center; padding: 6px 12px; line-height: 1.4;
}
`);
fs.writeFileSync(path.join(OUT, '.nojekyll'), '');
fs.writeFileSync(
  path.join(OUT, 'README.md'),
  `# ${settings.restaurant.name} – online menu (demo)\n\nStatic demo of the guest menu. Orders are not sent to the restaurant.\n`
);
console.log(`Built demo in ${OUT}`);
