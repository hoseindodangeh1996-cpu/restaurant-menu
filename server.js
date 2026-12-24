'use strict';

const path = require('node:path');

// Load .env if present (Node 20.12+). Real environment variables win over the file.
try {
  process.loadEnvFile(path.join(__dirname, '.env'));
} catch {
  // No .env file: rely on the process environment.
}

const { createApp } = require('./lib/app');

if (process.env.NODE_ENV === 'production' && !process.env.TABLE_TOKEN_SECRET) {
  console.error('Refusing to start: TABLE_TOKEN_SECRET must be set in production.');
  process.exit(1);
}

const port = Number(process.env.PORT) || 3000;
const { app } = createApp();

app.listen(port, () => {
  console.log(`Restaurant menu running on http://localhost:${port}`);
});
