const currentTime = document.querySelector('#current-time');
const addressForm = document.querySelector('#new-tab-address-form');
const address = document.querySelector('#new-tab-address');
const speedDials = document.querySelector('#speed-dials');
const frequentlyVisited = document.querySelector('#frequently-visited');
const addSpeedDial = document.querySelector('#add-speed-dial');
const speedDialSection = speedDials.closest('.start-section');
const recentSection = frequentlyVisited.closest('.start-section');
let clock24Hour = false;
const SEARCH_ENGINE_NAMES = { google: 'Google', bing: 'Bing', ecosia: 'Ecosia', startpage: 'Startpage' };

function renderClock(now = new Date()) {
  currentTime.textContent = new Intl.DateTimeFormat(undefined, {
    hour: clock24Hour ? '2-digit' : 'numeric',
    minute: '2-digit',
    hourCycle: clock24Hour ? 'h23' : 'h12'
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
  currentTime.hidden = appearance?.showClock === false;
  speedDialSection.hidden = appearance?.showSpeedDials === false;
  recentSection.hidden = appearance?.showRecentSites === false;
  if (clock24Hour !== (appearance?.clock24Hour === true)) {
    clock24Hour = appearance?.clock24Hour === true;
    renderClock();
  }
}

function applyTheme(theme) {
  if (!theme) return;
  const root = document.documentElement;
  ArtemisThemes.applyColor(root, theme);
  const background = theme.unavailable ? null : ArtemisThemes.newTabBackground(theme);
  if (background) {
    root.style.setProperty('--theme-background', background.css);
    root.dataset.themeBackground = background.dark ? 'dark' : 'light';
  } else {
    root.style.removeProperty('--theme-background');
    delete root.dataset.themeBackground;
  }
  document.querySelector('#customize-theme').hidden = Boolean(theme.unavailable);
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
  speedDials.replaceChildren(...dials.map((entry) => makeDial(entry)));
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

addressForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const input = address.value.trim();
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

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) applyAppearance();
});

document.querySelector('#customize-theme').addEventListener('click', () => window.artemisNewTab?.customize());

updateClock();
window.artemisNewTab?.onAppearanceChanged(applyAppearance);
window.artemisNewTab?.onThemeChanged(applyTheme);
window.artemisNewTab?.getTheme().then(applyTheme);
applyAppearance();
loadStartPage();
