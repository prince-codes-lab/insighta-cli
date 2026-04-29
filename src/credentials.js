const fs   = require('fs');
const path = require('path');
const os   = require('os');

const CREDS_DIR  = path.join(os.homedir(), '.insighta');
const CREDS_FILE = path.join(CREDS_DIR, 'credentials.json');

function load() {
  try {
    return JSON.parse(fs.readFileSync(CREDS_FILE, 'utf8'));
  } catch {
    return null;
  }
}

function save(data) {
  fs.mkdirSync(CREDS_DIR, { recursive: true });
  fs.writeFileSync(CREDS_FILE, JSON.stringify(data, null, 2), { mode: 0o600 });
}

function clear() {
  try { fs.unlinkSync(CREDS_FILE); } catch {}
}

module.exports = { load, save, clear };
