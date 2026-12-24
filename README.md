# Restaurant digital menu and table ordering

Mobile-first menu for 10 tables. Guests scan a table QR code, see the menu in
Persian, English, Armenian, Arabic or Russian, place an order, and request the
bill (card or cash). Reception gets every order and payment request on a PIN-protected
dashboard and on Telegram.

## Folder layout

```
restaurant-menu/
├── server.js              # entry point (loads .env, starts Express)
├── lib/
│   ├── app.js             # routes: guest API, reception API, static files
│   ├── menu.js            # localisation, price resolution, bill totals
│   ├── tokens.js          # signed table tokens (HMAC), PIN comparison
│   ├── store.js           # JSON file store (atomic writes)
│   ├── notify.js          # Telegram alerts to reception
│   ├── qr.js              # table links, QR SVG, printable sheet
│   └── rate-limit.js
├── data/
│   ├── menu.json          # all items, categories and translations (edit prices here)
│   ├── settings.json      # restaurant name, table count, 10% service, languages
│   └── db.json            # created at runtime: orders, sessions, availability overrides
├── public/
│   ├── index.html         # guest menu (table QR lands here)
│   ├── reception.html     # reception dashboard (PIN)
│   ├── css/app.css
│   ├── js/i18n.js         # UI strings for the 5 languages
│   ├── js/app.js          # guest app
│   ├── js/reception.js    # dashboard
│   └── img/menu/<itemId>.jpg   # item photos (missing ones show a placeholder)
├── scripts/make-qr.js     # PNG per table + print sheet
└── tests/api.test.js      # API tests (npm test)
```

## Requirements

- Node.js 20.12 or newer (Node 22/24 recommended)
- A domain or subdomain (for example `menu.yourdomain.com`) with HTTPS

## 1. Configure

```bash
cp .env.example .env
```

Edit `.env`:

| Variable | Purpose |
|---|---|
| `PUBLIC_BASE_URL` | Public address of the menu, with a trailing slash. Goes into the QR codes. |
| `TABLE_TOKEN_SECRET` | Long random string (64+ characters). Generate with `openssl rand -hex 32`. **Keep it.** Changing it breaks every printed QR code. |
| `RECEPTION_PIN` | PIN for the dashboard and the QR sheet. |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | Optional. Reception alerts. The token never reaches the browser. |
| `REQUIRE_TABLE_TOKEN` | Keep `true` in production. |
| `TRUST_PROXY` | Set `1` when behind nginx/Apache (real client IPs for rate limiting). |

Restaurant settings are in `data/settings.json`:
`restaurant.name`, `tableCount`, `serviceChargeRate` (0.1 = 10%), `languages`.

### Telegram alerts (optional)

1. In Telegram, talk to `@BotFather`, create a bot, copy the token.
2. Add the bot to the reception group, send one message in it.
3. Get the chat id: open `https://api.telegram.org/bot<TOKEN>/getUpdates` and read `chat.id`.
4. Put both values in `.env`.

Without them, alerts are written to the server log and the dashboard still works.

## 2. Install and test locally

```bash
npm install
npm test          # 10 API tests
npm start         # http://localhost:3000
```

Open `http://localhost:3000/reception.html` and enter the PIN.

## 3. Create the table QR codes

Run this on the server (or on your PC with the same `.env`), after `PUBLIC_BASE_URL` and `TABLE_TOKEN_SECRET` are final:

```bash
npm run qr
```

This writes `output/qr/table-1.png` … `table-10.png` and `output/qr/print-sheet.html`.
Open the print sheet in a browser and print it (A4). The reception dashboard also has a
**Print QR sheet** button that does the same.

Each QR encodes `https://your-domain/?table=N&t=<signature>`. A guest who edits `table=`
gets "This table link is not valid", because the signature only matches the printed table.

## 4. Deploy

### Option A: VPS (recommended)

```bash
sudo apt install -y nodejs npm nginx certbot python3-certbot-nginx   # or install Node 20+ via nvm
git clone <your repo> /var/www/restaurant-menu   # or upload the folder
cd /var/www/restaurant-menu
npm ci --omit=dev
cp .env.example .env && nano .env                # fill in production values
npm install -g pm2
pm2 start server.js --name restaurant-menu
pm2 save && pm2 startup
```

Nginx site (`/etc/nginx/sites-available/menu`):

```nginx
server {
    server_name menu.yourdomain.com;
    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

```bash
sudo ln -s /etc/nginx/sites-available/menu /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d menu.yourdomain.com
```

Then run `npm run qr` once on the server so the QR codes match the production domain.

### Option B: shared hosting with Node.js (cPanel "Setup Node.js App")

1. Upload the folder, create the app with Node 20+ and startup file `server.js`.
2. Enter the environment variables from `.env` in the panel (do not upload `.env` itself).
3. Run `npm install` from the panel. Set the application URL to `menu.yourdomain.com` or `yourdomain.com/menu`.
4. Run `npm run qr` in the panel terminal.

If the menu is under a sub-path such as `/menu/`, keep the trailing slash in `PUBLIC_BASE_URL`. All API calls in the frontend are relative, so they work under a sub-path.

## 5. Daily use (reception)

- Open `https://your-domain/reception.html`, enter the PIN. Keep it open on a tablet.
- Tiles show each table: grey = free, green = active, red = payment requested.
- Tap a table: see orders, change status (New, Preparing, Served), itemized bill with 10% service.
- After payment, press **Close table (paid)**. The table starts a new session.
- **Menu & availability** tab: switch items off when out of stock; change prices of single-size items.

## Updating the menu

- Prices, names, categories: edit `data/menu.json` and restart the app.
- Out-of-stock and quick price changes: use the dashboard (saved to `data/db.json`, survives restarts).
- Photos: put `<itemId>.jpg` in `public/img/menu/` (for example `public/img/menu/pepsi.jpg`).
  Use 4:3 landscape, at least 800×600. The `itemId` is the `id` field in `menu.json`.
- Translations: `hy` and `ru` names (and `ar` where the PDF had none) are draft translations.
  Have a native speaker review them in `data/menu.json` before opening.

## Security notes

- Bot tokens and the PIN exist only on the server. The browser never sees them.
- Prices are recalculated on the server; client-sent prices are ignored.
- Table tokens are HMAC-SHA256 signatures; comparisons are constant-time.
- Reception endpoints are rate-limited; the order endpoint is rate-limited per IP.
- Guest notes are stored and displayed as plain text (no HTML).
- Back up `data/db.json` regularly (it holds orders and availability).
- Rotate `RECEPTION_PIN` if staff leave. Rotating `TABLE_TOKEN_SECRET` requires reprinting all QR codes.

## Known limits (by design, for a single restaurant)

- Storage is a JSON file, fine for one restaurant with 10 tables. Move to a database if you grow.
- Khorak options are hidden until you set a price (`khorak.price` in `menu.json`). The PDF does not list Khorak prices.
- Breakfast items from the website are not in the PDF menu, so they are not included.
