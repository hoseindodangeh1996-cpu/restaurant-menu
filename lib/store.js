'use strict';

const fs = require('node:fs');
const path = require('node:path');

// Small JSON file store. Single process, synchronous writes via temp file + rename,
// so a crash mid-write never leaves a half-written db.json.
function createStore(file, defaults) {
  fs.mkdirSync(path.dirname(file), { recursive: true });

  let data;
  if (fs.existsSync(file)) {
    data = JSON.parse(fs.readFileSync(file, 'utf8'));
  } else {
    data = structuredClone(defaults);
    writeAtomic(file, data);
  }

  function writeAtomic(target, value) {
    const tmp = `${target}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf8');
    fs.renameSync(tmp, target);
  }

  return {
    get() {
      return data;
    },
    // Mutate via fn(data); persists only if fn does not throw.
    update(fn) {
      const result = fn(data);
      writeAtomic(file, data);
      return result;
    },
  };
}

module.exports = { createStore };
