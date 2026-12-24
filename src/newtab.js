const currentTime = document.querySelector('#current-time');
const currentDate = document.querySelector('#current-date');
const addressForm = document.querySelector('#new-tab-address-form');
const address = document.querySelector('#new-tab-address');
const shortcutRow = document.querySelector('#shortcut-row');
const frequentlyVisited = document.querySelector('#frequently-visited');
const addSpeedDial = document.querySelector('#add-speed-dial');
const recentSection = document.querySelector('#sites-extra');
const photoSource = document.querySelector('#photo-source');
let clock24Hour = false;
let dailyEnabled = true;
let photoPage = '';
const SEARCH_ENGINE_NAMES = { google: 'Google', bing: 'Bing', ecosia: 'Ecosia', startpage: 'Startpage' };

function renderClock(now = new Date()) {
  currentTime.textContent = new Intl.DateTimeFormat(undefined, {
    hour: clock24Hour ? '2-digit' : 'numeric',
    minute: '2-digit',
    hourCycle: clock24Hour ? 'h23' : 'h12'
  }).format(now);
  currentDate.textContent = new Intl.DateTimeFormat(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric'
  }).format(now);
}

function updateClock() {
  const now = new Date();
  renderClock(now);

  const millisecondsUntilNextMinute = (60 - now.getSeconds()) * 1000 - now.getMilliseconds();
  window.setTimeout(updateClock, millisecondsUntilNextMinute + 20);
}

async function applyAppearance(appearance) {
  appearance = appearance || await window.artemisNewTab?.getAppearance();
  document.documentElement.dataset.theme = appearance?.theme || 'system';
  address.placeholder = `Search ${SEARCH_ENGINE_NAMES[appearance?.searchEngine] || 'Google'} or enter website`;
  document.documentElement.style.setProperty('--glass-opacity', String((appearance?.glassOpacity ?? 14) / 100));
  document.documentElement.dataset.reduceMotion = appearance?.reduceMotion ? 'on' : 'off';
  window.ArtemisThemes?.applyFont(document.documentElement, appearance?.fontFamily);
  currentTime.hidden = appearance?.showClock === false;
  currentDate.hidden = appearance?.showClock === false;
  shortcutRow.hidden = appearance?.showSpeedDials === false;
  recentSection.hidden = appearance?.showRecentSites === false;
  if (clock24Hour !== (appearance?.clock24Hour === true)) {
    clock24Hour = appearance?.clock24Hour === true;
    renderClock();
  }
  const nextDaily = appearance?.dailyWallpaper !== false;
  if (nextDaily !== dailyEnabled || !document.documentElement.dataset.dailyWallpaper) {
    dailyEnabled = nextDaily;
    loadDailyWallpaper();
  }
}

let themeBackdrop = null;

function applyTheme(theme) {
  if (!theme) return;
  const root = document.documentElement;
  ArtemisThemes.applyColor(root, theme);
  themeBackdrop = theme.unavailable ? null : ArtemisThemes.newTabBackground(theme);
  paintBackdrop();
  document.querySelector('#customize-theme').hidden = Boolean(theme.unavailable);
}

function paintBackdrop() {
  const root = document.documentElement;
  if (root.dataset.dailyWallpaper === 'on') {
    root.style.removeProperty('--theme-background');
    delete root.dataset.themeBackground;
    return;
  }
  if (themeBackdrop) {
    root.style.setProperty('--theme-background', themeBackdrop.css);
    root.dataset.themeBackground = themeBackdrop.dark ? 'dark' : 'light';
  } else {
    root.style.removeProperty('--theme-background');
    delete root.dataset.themeBackground;
  }
}

function makeShortcut(entry) {
  const shortcut = document.createElement('button');
  shortcut.type = 'button';
  shortcut.className = 'shortcut';
  shortcut.title = entry.url;
  const mark = document.createElement('span');
  mark.className = 'shortcut-mark';
  mark.textContent = siteInitial(entry.name || entry.title || entry.host);
  const name = document.createElement('span');
  name.className = 'shortcut-name';
  name.textContent = entry.name || entry.title || entry.host;
  shortcut.append(mark, name);
  shortcut.addEventListener('click', () => window.artemisNewTab?.navigate(entry.url));
  return shortcut;
}

function makeDial(entry, { frequent = false } = {}) {
  const dial = document.createElement('button');
  dial.type = 'button';
  dial.className = 'site-dial';
  dial.title = entry.url;

  const monogram = document.createElement('span');
  monogram.className = 'dial-monogram';
  monogram.textContent = siteInitial(entry.name || entry.title || entry.host);

  const copy = document.createElement('span');
  copy.className = 'dial-copy';
  const name = document.createElement('span');
  name.className = 'dial-name';
  name.textContent = entry.name || entry.title || entry.host;
  const host = document.createElement('span');
  host.className = 'dial-host';
  host.textContent = entry.host || hostFromURL(entry.url);
  copy.append(name, host);
  dial.append(monogram, copy);
  dial.addEventListener('click', () => window.artemisNewTab?.navigate(entry.url));
  if (frequent) dial.dataset.frequent = 'true';
  return dial;
}

function siteInitial(value) {
  const initial = String(value || 'A').trim().charAt(0);
  return initial ? initial.toUpperCase() : 'A';
}

function hostFromURL(value) {
  try {
    return new URL(value).hostname.replace(/^www\./, '');
  } catch {
    return value;
  }
}

function renderStartPage(data) {
  const notice = document.querySelector('#private-notice');
  notice.hidden = !data.privateMode;
  notice.textContent = data.privateMode === 'timed'
    ? 'Timed private session. When the timer ends, this window closes and its history, cookies and site data are erased.'
    : 'Private window. Artemis won’t keep your history, cookies or site data after you close it. Downloads and bookmarks you add are kept.';
  document.documentElement.dataset.windowKind = data.privateMode || 'normal';
  recentSection.classList.toggle('private-hidden', Boolean(data.privateMode));
  const dials = data.speedDials || [];
  const maximum = Number(data.maxSpeedDials) || 6;
  const canAdd = typeof data.canAddSpeedDial === 'boolean'
    ? data.canAddSpeedDial
    : dials.length < maximum;
  shortcutRow.replaceChildren(...dials.map((entry) => makeShortcut(entry)), addSpeedDial);
  addSpeedDial.disabled = !canAdd;
  addSpeedDial.setAttribute('aria-disabled', String(!canAdd));
  addSpeedDial.title = canAdd ? 'Add speed dial' : `Maximum of ${maximum} speed dials`;

  const frequent = data.frequentlyVisited || [];
  if (!frequent.length) {
    const empty = document.createElement('div');
    empty.className = 'empty-start-section';
    empty.textContent = 'Sites you visit will appear here.';
    frequentlyVisited.replaceChildren(empty);
    return;
  }
  frequentlyVisited.replaceChildren(...frequent.map((entry) => makeDial(entry, { frequent: true })));
}

async function loadStartPage() {
  const data = await window.artemisNewTab?.getStartPage();
  if (data) renderStartPage(data);
}

const suggestPanel = document.querySelector('#new-tab-suggestions');
let suggestItems = [];
let suggestIndex = -1;
let suggestToken = 0;
let suggestTimer;

function hideSuggestions() {
  suggestToken += 1;
  suggestItems = [];
  suggestIndex = -1;
  suggestPanel.hidden = true;
  suggestPanel.replaceChildren();
}

function paintSuggestions() {
  suggestPanel.replaceChildren(...suggestItems.map((item, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `suggest-item${index === suggestIndex ? ' active' : ''}`;
    button.setAttribute('role', 'option');
    const mark = document.createElement('span');
    mark.textContent = item.kind === 'history' ? '◷' : '⌕';
    const copy = document.createElement('span');
    const title = document.createElement('span');
    title.className = 'suggest-title';
    title.textContent = item.title || item.url;
    copy.append(title);
    if (item.detail) {
      const detail = document.createElement('span');
      detail.className = 'suggest-detail';
      detail.textContent = item.detail;
      copy.append(detail);
    }
    button.append(mark, copy);
    button.addEventListener('mousedown', (event) => {
      event.preventDefault();
      const value = item.kind === 'history' ? item.url : item.title;
      hideSuggestions();
      if (value) window.artemisNewTab?.navigate(value);
    });
    return button;
  }));
  suggestPanel.hidden = suggestItems.length === 0;
}

function scheduleSuggestions() {
  clearTimeout(suggestTimer);
  const query = address.value.trim();
  if (!query || document.activeElement !== address) {
    hideSuggestions();
    return;
  }
  suggestTimer = setTimeout(async () => {
    const token = ++suggestToken;
    const result = await window.artemisNewTab?.suggest(query);
    if (token !== suggestToken || document.activeElement !== address || address.value.trim() !== query) return;
    suggestItems = Array.isArray(result?.items) ? result.items : [];
    suggestIndex = -1;
    paintSuggestions();
  }, 160);
}

address.addEventListener('input', scheduleSuggestions);
address.addEventListener('keydown', (event) => {
  if (suggestPanel.hidden) return;
  if (event.key === 'ArrowDown') {
    event.preventDefault();
    suggestIndex = Math.min(suggestItems.length - 1, suggestIndex + 1);
    paintSuggestions();
  } else if (event.key === 'ArrowUp') {
    event.preventDefault();
    suggestIndex = Math.max(-1, suggestIndex - 1);
    paintSuggestions();
  } else if (event.key === 'Escape') {
    event.preventDefault();
    hideSuggestions();
  }
});
address.addEventListener('blur', () => setTimeout(hideSuggestions, 120));

addressForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const picked = suggestIndex >= 0 ? suggestItems[suggestIndex] : null;
  const input = picked ? (picked.kind === 'history' ? picked.url : picked.title) : address.value.trim();
  hideSuggestions();
  if (input) window.artemisNewTab?.navigate(input);
});

addSpeedDial.addEventListener('click', async () => {
  if (addSpeedDial.disabled) return;
  const url = window.prompt('Website address');
  if (!url?.trim()) return;
  const name = window.prompt('Name for this speed dial (optional)') || '';
  try {
    const data = await window.artemisNewTab?.addSpeedDial({ name, url });
    if (data) renderStartPage(data);
  } catch (error) {
    window.alert(error.message || 'Artemis could not add that speed dial.');
  }
});

function setHomePane(pane) {
  const next = pane === 'sites' ? 'sites' : 'today';
  document.documentElement.dataset.homePane = next;
  try { localStorage.setItem('artemis-home-pane', next); } catch { /* private storage can be unavailable */ }
  for (const button of document.querySelectorAll('.home-switch button')) {
    button.setAttribute('aria-pressed', String(button.dataset.homePane === next));
  }
}

function renderDaily(picture) {
  const root = document.documentElement;
  const title = document.querySelector('#day-title');
  const copy = document.querySelector('#day-copy');
  const kicker = document.querySelector('#day-kicker');
  if (!picture?.enabled || !picture.image) {
    delete root.dataset.dailyWallpaper;
    root.style.removeProperty('--wallpaper-image');
    photoPage = '';
    photoSource.hidden = true;
    kicker.textContent = 'Today';
    title.textContent = picture?.enabled ? 'Photo unavailable' : 'Clear glass';
    copy.textContent = picture?.enabled
      ? 'Wikimedia Commons could not be reached. Yesterday’s photo will return when it can.'
      : 'Turn on the daily photo in Home and startup for a new freely licensed picture each morning.';
    paintBackdrop();
    return;
  }
  root.style.setProperty('--wallpaper-image', `url("${picture.image}")`);
  root.dataset.dailyWallpaper = 'on';
  paintBackdrop();
  photoPage = picture.page || '';
  photoSource.hidden = false;
  photoSource.textContent = picture.credit ? `Photo by ${picture.credit}` : 'Wikimedia Commons';
  kicker.textContent = 'Picture of the day';
  title.textContent = picture.title || 'Wikimedia Commons';
  copy.textContent = [picture.credit, picture.license].filter(Boolean).join(' · ');
}

async function loadDailyWallpaper() {
  if (!dailyEnabled) {
    renderDaily({ enabled: false });
    return;
  }
  try {
    renderDaily(await window.artemisNewTab?.getDailyWallpaper());
  } catch {
    renderDaily({ enabled: true, image: null });
  }
}

function renderShield(shield) {
  const count = Math.max(0, Number(shield?.blocked) || 0);
  document.querySelector('#shield-count').textContent = count.toLocaleString();
  document.querySelector('#shield-level').textContent = shield?.title || 'Strong';
  const width = count === 0 ? 6 : Math.min(100, 18 + Math.log10(count + 1) * 32);
  document.querySelector('#shield-fill').style.width = `${width}%`;
}

async function loadShield() {
  try {
    const shield = await window.artemisNewTab?.getShield();
    if (shield) renderShield(shield);
  } catch {
    // The lock screen can refuse the request; the card stays at zero.
  }
}

document.querySelector('.home-switch').addEventListener('click', (event) => {
  const button = event.target.closest('[data-home-pane]');
  if (button) setHomePane(button.dataset.homePane);
});

photoSource.addEventListener('click', () => {
  if (photoPage) window.artemisNewTab?.navigate(photoPage);
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  applyAppearance();
  loadShield();
});

document.querySelector('#customize-theme').addEventListener('click', () => window.artemisNewTab?.customize());

let storedPane = 'today';
try { storedPane = localStorage.getItem('artemis-home-pane') || 'today'; } catch { /* keep Today */ }
setHomePane(storedPane);
updateClock();
window.artemisNewTab?.onShield?.(renderShield);
window.artemisNewTab?.onAppearanceChanged(applyAppearance);
window.artemisNewTab?.onThemeChanged(applyTheme);
window.artemisNewTab?.getTheme().then(applyTheme);
applyAppearance();
loadStartPage();
loadShield();
