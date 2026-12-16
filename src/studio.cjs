const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const COLORS = ['blue', 'purple', 'pink', 'red', 'orange', 'yellow', 'green', 'graphite'];
const MAX_SPACES = 6;

function cleanName(value, fallback) {
  const name = String(value || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 32);
  return name || fallback;
}

function cleanID(value) {
  const id = String(value || '');
  return /^[a-z0-9-]{1,40}$/.test(id) ? id : '';
}

function cleanColor(value) {
  return COLORS.includes(value) ? value : 'blue';
}

function newID(prefix) {
  return `${prefix}-${crypto.randomBytes(4).toString('hex')}`;
}

class Studio {
  constructor(directory) {
    this.storePath = directory ? path.join(directory, 'studio.json') : null;
    this.spaces = [{ id: 'personal', name: 'Personal', color: 'blue' }];
    this.activeSpaceId = 'personal';
  }

  static memoryFrom(other) {
    const studio = new Studio(null);
    if (!other) return studio;
    studio.spaces = other.spaces.map((space) => ({ ...space }));
    studio.activeSpaceId = other.activeSpaceId;
    return studio;
  }

  chrome() {
    return {
      spaces: this.spaces.map((space) => ({ id: space.id, name: space.name, color: space.color })),
      activeSpaceId: this.activeSpaceId
    };
  }

  restore() {
    if (!this.storePath) return;
    try {
      const stored = JSON.parse(fs.readFileSync(this.storePath, 'utf8'));
      const spaces = (Array.isArray(stored.spaces) ? stored.spaces : [])
        .map((space) => ({ id: cleanID(space?.id), name: cleanName(space?.name, ''), color: cleanColor(space?.color) }))
        .filter((space) => space.id && space.name)
        .slice(0, MAX_SPACES);
      if (spaces.length) this.spaces = spaces;
      const active = cleanID(stored.activeSpaceId);
      this.activeSpaceId = this.spaces.some((space) => space.id === active) ? active : this.spaces[0].id;
    } catch {
      // A missing file starts as one Personal space.
    }
  }

  persist() {
    if (!this.storePath) return;
    try {
      fs.writeFileSync(this.storePath, JSON.stringify({
        spaces: this.spaces,
        activeSpaceId: this.activeSpaceId
      }), { mode: 0o600 });
    } catch (error) {
      console.warn('Unable to save Artemis spaces:', error.message);
    }
  }

  select(id) {
    if (!this.spaces.some((space) => space.id === id) || this.activeSpaceId === id) return false;
    this.activeSpaceId = id;
    this.persist();
    return true;
  }

  addSpace(name) {
    if (this.spaces.length >= MAX_SPACES) return '';
    const used = new Set(this.spaces.map((space) => space.color));
    const color = COLORS.find((entry) => !used.has(entry)) || COLORS[this.spaces.length % COLORS.length];
    const space = { id: newID('space'), name: cleanName(name, 'Space'), color };
    this.spaces.push(space);
    this.activeSpaceId = space.id;
    this.persist();
    return space.id;
  }

  renameSpace(id, name) {
    const space = this.spaces.find((entry) => entry.id === id);
    if (!space) return false;
    space.name = cleanName(name, space.name);
    this.persist();
    return true;
  }

  removeSpace(id) {
    if (this.spaces.length < 2) return '';
    const index = this.spaces.findIndex((space) => space.id === id);
    if (index < 0) return '';
    this.spaces.splice(index, 1);
    if (!this.spaces.some((space) => space.id === this.activeSpaceId)) this.activeSpaceId = this.spaces[0].id;
    this.persist();
    return this.activeSpaceId;
  }
}

module.exports = { Studio };
