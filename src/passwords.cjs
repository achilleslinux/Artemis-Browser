const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { promisify } = require('node:util');

const scrypt = promisify(crypto.scrypt);
const CHECK_TEXT = 'artemis-vault-ok';
const MAX_ENTRIES = 500;
const AUTO_LOCK_MINUTES = new Set([0, 1, 5, 15, 30, 60]);

function encrypt(key, value) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return {
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    data: data.toString('base64')
  };
}

function decrypt(key, blob) {
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(blob.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(blob.tag, 'base64'));
  const json = Buffer.concat([decipher.update(Buffer.from(blob.data, 'base64')), decipher.final()]).toString('utf8');
  return JSON.parse(json);
}

function validPassword(value) {
  return typeof value === 'string' && value.length >= 4 && value.length <= 64;
}

function originOf(url) {
  try {
    const parsed = new URL(url);
    if (!['http:', 'https:'].includes(parsed.protocol)) return '';
    return parsed.origin;
  } catch {
    return '';
  }
}

/** Saved logins for one profile. The vault password encrypts them; Artemis forgets the key when the vault locks. */
class PasswordVault {
  constructor(directory) {
    this.storePath = directory ? path.join(directory, 'passwords.json') : null;
    this.salt = null;
    this.check = null;
    this.entries = [];
    this.ignored = [];
    this.autoLockMinutes = 15;
    this.key = null;
    this.open = null;
    this.pending = null;
  }

  get enabled() {
    return Boolean(this.salt && this.check);
  }

  get locked() {
    return this.enabled && !this.key;
  }

  snapshot() {
    return {
      enabled: this.enabled,
      locked: this.locked,
      count: this.entries.length,
      autoLockMinutes: this.autoLockMinutes
    };
  }

  async restore() {
    if (!this.storePath) return this.snapshot();
    try {
      const stored = JSON.parse(await fs.readFile(this.storePath, 'utf8'));
      if (typeof stored.salt === 'string' && stored.check?.iv && stored.check?.tag && stored.check?.data) {
        this.salt = stored.salt;
        this.check = stored.check;
      }
      this.autoLockMinutes = AUTO_LOCK_MINUTES.has(stored.autoLockMinutes) ? stored.autoLockMinutes : 15;
      this.ignored = Array.isArray(stored.ignored) ? stored.ignored.filter((origin) => originOf(origin) === origin).slice(0, 200) : [];
      this.entries = Array.isArray(stored.entries)
        ? stored.entries.filter((entry) => entry && entry.id && originOf(entry.origin) === entry.origin && entry.secret?.data).slice(0, MAX_ENTRIES)
        : [];
    } catch (error) {
      if (error.code !== 'ENOENT') console.warn('Unable to restore Artemis passwords:', error.message);
    }
    return this.snapshot();
  }

  async persist() {
    if (!this.storePath) return;
    const payload = {
      version: 1,
      salt: this.salt,
      check: this.check,
      autoLockMinutes: this.autoLockMinutes,
      ignored: this.ignored,
      entries: this.entries
    };
    await fs.mkdir(path.dirname(this.storePath), { recursive: true });
    const temporary = `${this.storePath}.${process.pid}.tmp`;
    await fs.writeFile(temporary, JSON.stringify(payload), { mode: 0o600 });
    await fs.rename(temporary, this.storePath);
    await fs.chmod(this.storePath, 0o600).catch(() => {});
  }

  async derive(password) {
    return scrypt(password.normalize('NFKC'), Buffer.from(this.salt, 'base64'), 32, { N: 16384, r: 8, p: 1 });
  }

  unlockWithKey(key) {
    const marker = decrypt(key, this.check);
    if (marker !== CHECK_TEXT) throw new Error('Wrong password.');
    this.key = key;
    this.open = this.entries.map((entry) => {
      const secret = decrypt(key, entry.secret);
      return {
        id: entry.id,
        origin: entry.origin,
        username: String(secret.username || ''),
        password: String(secret.password || ''),
        updatedAt: entry.updatedAt
      };
    });
  }

  async setPassword(password) {
    if (!this.storePath) return { error: 'Passwords aren’t saved in a private window.' };
    if (!validPassword(password)) return { error: 'Use a password of 4 to 64 characters.' };
    if (this.enabled) return { error: 'The vault already has a password.' };
    this.salt = crypto.randomBytes(16).toString('base64');
    const key = await this.derive(password);
    this.check = encrypt(key, CHECK_TEXT);
    this.key = key;
    this.open = [];
    await this.persist();
    await this.keepPending();
    return { ok: true, state: this.snapshot() };
  }

  async unlock(password) {
    if (!this.enabled) return { error: 'Set a password lock first.', state: this.snapshot() };
    if (!this.locked) return { ok: true, state: this.snapshot() };
    try {
      this.unlockWithKey(await this.derive(password));
    } catch {
      this.key = null;
      this.open = null;
      return { error: 'Wrong password.', state: this.snapshot() };
    }
    await this.keepPending();
    return { ok: true, state: this.snapshot() };
  }

  lock() {
    if (this.key) this.key.fill(0);
    this.key = null;
    this.open = null;
    return this.snapshot();
  }

  async changePassword(current, next) {
    if (!this.enabled) return { error: 'Set a password lock first.' };
    if (!validPassword(next)) return { error: 'Use a password of 4 to 64 characters.' };
    if (this.locked) {
      const unlocked = await this.unlock(current);
      if (unlocked.error) return unlocked;
    } else {
      try {
        const trial = await this.derive(current);
        decrypt(trial, this.check);
        trial.fill(0);
      } catch {
        return { error: 'Wrong password.', state: this.snapshot() };
      }
    }
    const previous = this.key;
    this.salt = crypto.randomBytes(16).toString('base64');
    const key = await this.derive(next);
    this.check = encrypt(key, CHECK_TEXT);
    this.entries = this.open.map((entry) => ({
      id: entry.id,
      origin: entry.origin,
      updatedAt: entry.updatedAt,
      secret: encrypt(key, { username: entry.username, password: entry.password })
    }));
    if (previous && previous !== key) previous.fill(0);
    this.key = key;
    await this.persist();
    return { ok: true, state: this.snapshot() };
  }

  async disable(password) {
    const unlocked = await this.unlock(password);
    if (unlocked.error) return unlocked;
    if (this.key) this.key.fill(0);
    this.key = null;
    this.open = null;
    this.salt = null;
    this.check = null;
    this.entries = [];
    this.pending = null;
    await this.persist();
    return { ok: true, state: this.snapshot() };
  }

  async setAutoLock(minutes) {
    if (!AUTO_LOCK_MINUTES.has(minutes)) return this.snapshot();
    this.autoLockMinutes = minutes;
    await this.persist();
    return this.snapshot();
  }

  list(query = '') {
    if (this.locked || !this.open) return [];
    const needle = String(query || '').trim().toLowerCase();
    return this.open
      .filter((entry) => !needle || entry.origin.toLowerCase().includes(needle) || entry.username.toLowerCase().includes(needle))
      .sort((left, right) => right.updatedAt - left.updatedAt)
      .map(({ id, origin, username, updatedAt }) => ({ id, origin, username, updatedAt }));
  }

  reveal(id) {
    if (!this.open) return null;
    const entry = this.open.find((item) => item.id === id);
    return entry ? entry.password : null;
  }

  match(origin) {
    if (!this.open) return null;
    return this.open
      .filter((entry) => entry.origin === origin)
      .sort((left, right) => right.updatedAt - left.updatedAt)[0] || null;
  }

  consider(origin, username, password) {
    if (!origin || !password) return 'ignore';
    if (this.ignored.includes(origin)) return 'ignored';
    if (!this.enabled) return 'setup';
    if (this.locked || !this.open) return 'locked';
    const existing = this.open.find((entry) => entry.origin === origin && entry.username === username);
    if (existing && existing.password === password) return 'duplicate';
    if (existing) return 'update';
    return 'save';
  }

  async save({ origin, username, password }) {
    if (!this.open || !origin || !password) return this.snapshot();
    const now = Date.now();
    const existing = this.open.find((entry) => entry.origin === origin && entry.username === username);
    if (existing) {
      existing.password = password;
      existing.updatedAt = now;
    } else {
      this.open.unshift({ id: crypto.randomUUID(), origin, username, password, updatedAt: now });
      if (this.open.length > MAX_ENTRIES) this.open.length = MAX_ENTRIES;
    }
    this.entries = this.open.map((entry) => ({
      id: entry.id,
      origin: entry.origin,
      updatedAt: entry.updatedAt,
      secret: encrypt(this.key, { username: entry.username, password: entry.password })
    }));
    await this.persist();
    return this.snapshot();
  }

  async remove(id) {
    if (!this.open) return { error: 'Unlock your passwords first.', state: this.snapshot() };
    this.open = this.open.filter((entry) => entry.id !== id);
    this.entries = this.entries.filter((entry) => entry.id !== id);
    await this.persist();
    return { ok: true, state: this.snapshot() };
  }

  async ignore(origin) {
    if (origin && !this.ignored.includes(origin)) {
      this.ignored.push(origin);
      await this.persist();
    }
  }

  async keepPending() {
    if (!this.pending || !this.open) return;
    const pending = this.pending;
    this.pending = null;
    await this.save(pending);
  }
}

function watchLoginForms(report) {
  let last = '';
  const send = (form) => {
    if (!form || typeof form.querySelector !== 'function') return;
    const password = form.querySelector('input[type="password"]');
    if (!password || !password.value) return;
    const user = form.querySelector('input[type="email"], input[autocomplete="username"], input[type="text"]');
    const username = user ? user.value : '';
    const key = `${username}\n${password.value}`;
    if (key === last) return;
    last = key;
    report(String(username).slice(0, 200), String(password.value).slice(0, 500));
  };
  document.addEventListener('submit', (event) => send(event.target), true);
  document.addEventListener('click', (event) => {
    const target = event.target;
    const button = target && target.closest && target.closest('button, input[type="submit"]');
    if (!button) return;
    send(button.form || (button.closest && button.closest('form')));
  }, true);
}

function fillLogin(login) {
  const setValue = (element, value) => {
    const prototype = Object.getPrototypeOf(element);
    const descriptor = Object.getOwnPropertyDescriptor(prototype, 'value')
      || Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    if (descriptor && descriptor.set) descriptor.set.call(element, value);
    else element.value = value;
    element.dispatchEvent(new Event('input', { bubbles: true }));
    element.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const password = document.querySelector('input[type="password"]');
  if (!password || password.value) return;
  const root = password.form || document;
  const user = root.querySelector('input[type="email"], input[autocomplete="username"], input[type="text"]');
  if (user && !user.value && login.username) setValue(user, login.username);
  setValue(password, login.password);
}

module.exports = { PasswordVault, originOf, watchLoginForms, fillLogin, AUTO_LOCK_MINUTES };
