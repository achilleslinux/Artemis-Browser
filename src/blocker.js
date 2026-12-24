const fs = require('node:fs/promises');
const path = require('node:path');
const lists = require('./blocker-lists.json');

const BUILTIN = new Set(['off', 'light', 'strong', 'aggressive']);
const SHARED_SECOND = new Set(['ac', 'co', 'com', 'edu', 'go', 'gov', 'ne', 'net', 'or', 'org']);
const LEVEL_COPY = [
  { id: 'off', title: 'Off', detail: 'Disable the Ad and Tracker Blocker.' },
  { id: 'light', title: 'Light', detail: 'Blocks most trackers and some ads.' },
  { id: 'strong', title: 'Strong', detail: 'Blocks more trackers and ads. Sites might break.' },
  { id: 'aggressive', title: 'Aggressive', detail: 'Blocks almost all trackers and ads. Sites will break.' }
];

function normaliseDomain(value) {
  let text = String(value || '').trim().toLowerCase();
  text = text.replace(/^[a-z][a-z0-9+.-]*:\/\//, '').replace(/^\/\//, '');
  text = text.split(/[/?#]/)[0].replace(/:\d+$/, '').replace(/^\*\./, '').replace(/\.$/, '');
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(text)) return '';
  if (text.length > 253) return '';
  return text;
}

function parseDomains(text, limit = 80) {
  const seen = new Set();
  const ignored = [];
  for (const line of String(text || '').split(/\n+/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const domain = normaliseDomain(trimmed);
    if (!domain) {
      ignored.push(trimmed);
      continue;
    }
    if (seen.size < limit) seen.add(domain);
  }
  return { domains: [...seen], ignored };
}

function hostOf(url) {
  try { return new URL(url).hostname.replace(/\.$/, '').toLowerCase(); }
  catch { return ''; }
}

function siteOf(host) {
  const parts = String(host || '').split('.').filter(Boolean);
  if (parts.length <= 2) return parts.join('.');
  if (parts.at(-1).length === 2 && SHARED_SECOND.has(parts.at(-2)) && parts.length >= 3) return parts.slice(-3).join('.');
  return parts.slice(-2).join('.');
}

function matches(host, domain) {
  return Boolean(host) && (host === domain || host.endsWith(`.${domain}`));
}

function listedDomains(level) {
  if (level === 'light') return lists.trackers;
  if (level === 'strong' || level === 'aggressive') return lists.trackers.concat(lists.ads);
  return [];
}

function isYouTubeHost(host) {
  return host === 'youtube.com' || host.endsWith('.youtube.com')
    || host === 'youtube-nocookie.com' || host.endsWith('.youtube-nocookie.com')
    || host === 'youtu.be';
}

function isYouTubeAdURL(url) {
  let parsed;
  try { parsed = new URL(url); }
  catch { return false; }
  const host = parsed.hostname.replace(/\.$/, '').toLowerCase();
  const path = parsed.pathname;
  if (isYouTubeHost(host) && (
    path.startsWith('/pagead') ||
    path.startsWith('/ptracking') ||
    path.startsWith('/api/stats/ads') ||
    path.startsWith('/api/stats/atr') ||
    path.startsWith('/pcs/activeview') ||
    path.startsWith('/get_midroll_info') ||
    path.startsWith('/youtubei/v1/player/ad_break')
  )) return true;
  if ((host === 'google.com' || host.endsWith('.google.com')) && path.startsWith('/pagead/')) return true;
  return false;
}

const YOUTUBE_AD_SCRIPT = `(() => {
  if (window.__artemisYouTubeAds) return;
  window.__artemisYouTubeAds = true;
  const skip = () => {
    if (!window.__artemisBlockYouTube) return;
    const wall = document.querySelector('ytd-enforcement-message-view-model');
    if (wall) {
      wall.closest('tp-yt-paper-dialog, ytd-popup-container, .ytd-popup-container')?.remove();
      wall.remove();
      document.querySelector('video')?.play?.();
    }
    document.querySelectorAll('.ytp-ad-overlay-close-button, .ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-skip-ad-button').forEach((button) => button.click());
    const player = document.querySelector('.html5-video-player.ad-showing, .html5-video-player.ad-interrupting');
    const video = (player && player.querySelector('video')) || document.querySelector('video');
    if (!player || !video) {
      if (video && video.dataset.artemisAd === '1') {
        video.playbackRate = 1;
        video.muted = video.dataset.artemisMuted === '1';
        delete video.dataset.artemisAd;
        delete video.dataset.artemisMuted;
      }
      return;
    }
    if (video.dataset.artemisAd !== '1') {
      video.dataset.artemisAd = '1';
      video.dataset.artemisMuted = video.muted ? '1' : '0';
    }
    video.muted = true;
    if (Number.isFinite(video.duration) && video.duration > 0) {
      try { video.currentTime = Math.max(0, video.duration - 0.05); } catch {}
    }
    try { video.playbackRate = 16; } catch {}
  };
  skip();
  new MutationObserver(skip).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
  setInterval(skip, 300);
})();`;

function shouldBlock({ url, resourceType, pageURL, level, edits, custom }) {
  if (!level || level === 'off') return false;
  if (resourceType === 'mainFrame') return false;
  if (/^(?:file|chrome|chrome-extension|devtools|artemis):/i.test(String(url || ''))) return false;
  const host = hostOf(url);
  if (!host) return false;
  const pageHost = hostOf(pageURL);
  const pageSite = siteOf(pageHost);
  const allow = edits?.allow || [];
  if (allow.some((domain) => matches(pageHost, domain) || matches(host, domain) || pageSite === domain)) return false;
  if (!custom && (level === 'strong' || level === 'aggressive') && isYouTubeAdURL(url)) return true;
  const domains = custom ? custom.domains : listedDomains(level).concat(edits?.block || []);
  if (domains.some((domain) => matches(host, domain))) {
    if (level === 'aggressive') return true;
    return !pageSite || siteOf(host) !== pageSite;
  }
  if (level === 'aggressive' && pageHost && siteOf(host) !== pageSite) {
    return lists.aggressiveLabels.includes(host.split('.')[0]);
  }
  return false;
}

class AdBlocker {
  constructor(userData) {
    this.userData = userData;
    this.level = 'strong';
    this.edits = {};
    this.custom = [];
    this.sessions = new Set();
    this.blocked = 0;
    this.painted = new WeakMap();
    this.onChange = null;
    this.onBlocked = null;
    this.blockNotice = null;
  }

  noteBlocked() {
    this.blocked += 1;
    if (this.blockNotice) return;
    this.blockNotice = setTimeout(() => {
      this.blockNotice = null;
      this.onBlocked?.(this.blocked);
    }, 200);
  }

  file() {
    const root = typeof this.userData === 'function' ? this.userData() : this.userData;
    return path.join(root, 'blocker.json');
  }

  snapshot() {
    return {
      level: this.level,
      edits: this.edits,
      custom: this.custom,
      blocked: this.blocked,
      counts: {
        light: lists.trackers.length,
        strong: lists.trackers.length + lists.ads.length,
        aggressive: lists.trackers.length + lists.ads.length
      },
      levels: LEVEL_COPY
    };
  }

  async restore() {
    try {
      const stored = JSON.parse(await fs.readFile(this.file(), 'utf8'));
      this.level = this.normaliseLevel(stored.level);
      this.edits = this.normaliseEdits(stored.edits);
      this.custom = this.normaliseCustom(stored.custom);
      if (!BUILTIN.has(this.level) && !this.custom.some((item) => item.id === this.level)) this.level = 'strong';
    } catch (error) {
      if (error.code !== 'ENOENT') console.warn('Unable to restore the Artemis ad blocker:', error.message);
    }
    this.reapply();
    return this.snapshot();
  }

  attach(browserSession) {
    if (!browserSession) return;
    this.sessions.add(browserSession);
    this.apply(browserSession);
  }

  reapply() {
    for (const browserSession of this.sessions) this.apply(browserSession);
  }

  apply(browserSession) {
    if (this.level === 'off') {
      browserSession.webRequest.onBeforeRequest(null);
      return;
    }
    browserSession.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (details, callback) => {
      let block = false;
      try {
        const custom = this.custom.find((item) => item.id === this.level) || null;
        const edits = custom ? { block: [], allow: [] } : (this.edits[this.level] || { block: [], allow: [] });
        let pageURL = details.referrer || '';
        try {
          const contents = details.webContents;
          if (contents && !contents.isDestroyed()) pageURL = contents.getURL() || pageURL;
        } catch {}
        block = shouldBlock({
          url: details.url,
          resourceType: details.resourceType,
          pageURL,
          level: custom ? 'custom' : this.level,
          edits,
          custom
        });
        if (block) this.noteBlocked();
      } catch {
        block = false;
      }
      callback(block ? { cancel: true } : {});
    });
  }

  cosmeticCSS(pageURL) {
    const custom = this.custom.find((item) => item.id === this.level);
    const cosmetic = this.level === 'strong' || this.level === 'aggressive' || custom;
    if (!cosmetic) return '';
    const allow = custom ? [] : (this.edits[this.level]?.allow || []);
    const host = hostOf(pageURL);
    if (allow.some((domain) => matches(host, domain) || siteOf(host) === domain)) return '';
    return `${lists.cosmetic} { display: none !important; }`;
  }

  async paint(contents) {
    if (!contents || contents.isDestroyed()) return;
    const previous = this.painted.get(contents);
    if (previous) {
      await contents.removeInsertedCSS(previous).catch(() => {});
      this.painted.delete(contents);
    }
    const css = this.cosmeticCSS(contents.getURL());
    if (css) {
      const key = await contents.insertCSS(css).catch(() => '');
      if (key) this.painted.set(contents, key);
    }
    await this.paintYouTube(contents);
  }

  youtubeAllowed(pageURL) {
    const host = hostOf(pageURL);
    const allow = this.edits[this.level]?.allow || [];
    return allow.some((domain) => matches(host, domain) || siteOf(host) === domain);
  }

  async paintYouTube(contents) {
    if (!contents || contents.isDestroyed()) return;
    const pageURL = contents.getURL();
    const host = hostOf(pageURL);
    const active = (this.level === 'strong' || this.level === 'aggressive') && isYouTubeHost(host) && !this.youtubeAllowed(pageURL);
    await contents.executeJavaScript(`window.__artemisBlockYouTube = ${active ? 'true' : 'false'};`, true).catch(() => {});
    if (!active) return;
    await contents.executeJavaScript(YOUTUBE_AD_SCRIPT, true).catch(() => {});
  }

  async setLevel(level) {
    const next = this.normaliseLevel(level);
    if (!BUILTIN.has(next) && !this.custom.some((item) => item.id === next)) return this.snapshot();
    this.level = next;
    await this.persist();
    this.reapply();
    this.onChange?.();
    return this.snapshot();
  }

  async saveEdit(level, blockText, allowText) {
    if (!BUILTIN.has(level) || level === 'off') return { ...this.snapshot(), ignored: [] };
    const block = parseDomains(blockText);
    const allow = parseDomains(allowText);
    this.edits[level] = { block: block.domains, allow: allow.domains };
    await this.persist();
    this.reapply();
    this.onChange?.();
    return { ...this.snapshot(), ignored: [...block.ignored, ...allow.ignored] };
  }

  async addCustom(name, domainText) {
    const title = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 40);
    if (!title) return { ...this.snapshot(), error: 'Give the level a name.' };
    if (this.custom.length >= 12) return { ...this.snapshot(), error: 'You can keep up to 12 custom levels.' };
    const parsed = parseDomains(domainText);
    if (!parsed.domains.length) return { ...this.snapshot(), error: 'Add at least one domain, like ads.example.com.' };
    const id = `custom-${Date.now().toString(36)}`;
    this.custom.push({ id, name: title, domains: parsed.domains });
    this.level = id;
    await this.persist();
    this.reapply();
    this.onChange?.();
    return { ...this.snapshot(), ignored: parsed.ignored };
  }

  async updateCustom(id, domainText) {
    const item = this.custom.find((level) => level.id === id);
    if (!item) return this.snapshot();
    const parsed = parseDomains(domainText);
    if (!parsed.domains.length) return { ...this.snapshot(), error: 'Add at least one domain, like ads.example.com.' };
    item.domains = parsed.domains;
    await this.persist();
    this.reapply();
    this.onChange?.();
    return { ...this.snapshot(), ignored: parsed.ignored };
  }

  async deleteCustom(id) {
    this.custom = this.custom.filter((item) => item.id !== id);
    if (this.level === id) this.level = 'strong';
    await this.persist();
    this.reapply();
    this.onChange?.();
    return this.snapshot();
  }

  normaliseLevel(value) {
    const level = String(value || '');
    if (BUILTIN.has(level) || this.custom.some((item) => item.id === level)) return level;
    return 'strong';
  }

  normaliseEdits(value) {
    const edits = {};
    for (const level of ['light', 'strong', 'aggressive']) {
      const entry = value?.[level] || {};
      edits[level] = {
        block: parseDomains((entry.block || []).join('\n')).domains,
        allow: parseDomains((entry.allow || []).join('\n')).domains
      };
    }
    return edits;
  }

  normaliseCustom(value) {
    if (!Array.isArray(value)) return [];
    return value.slice(0, 12).map((item) => ({
      id: String(item.id || '').slice(0, 40),
      name: String(item.name || 'Custom').replace(/\s+/g, ' ').trim().slice(0, 40) || 'Custom',
      domains: parseDomains((item.domains || []).join('\n')).domains
    })).filter((item) => item.id.startsWith('custom-') && item.domains.length);
  }

  async persist() {
    await fs.writeFile(this.file(), JSON.stringify({ level: this.level, edits: this.edits, custom: this.custom }, null, 2));
  }
}

module.exports = { AdBlocker, shouldBlock, isYouTubeAdURL, normaliseDomain, parseDomains, lists, LEVEL_COPY };
