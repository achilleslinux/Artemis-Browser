const tabStrip = document.querySelector('#tab-strip');
const address = document.querySelector('#address');
const addressForm = document.querySelector('#address-form');
const back = document.querySelector('#back');
const forward = document.querySelector('#forward');
const reload = document.querySelector('#reload');
const home = document.querySelector('#home');
const copyPage = document.querySelector('#copy-page');
const pastePage = document.querySelector('#paste-page');
const screenshotPage = document.querySelector('#screenshot-page');
const savePage = document.querySelector('#save-page');
const tabsToggle = document.querySelector('#tabs-toggle');
const tabEdge = document.querySelector('#tab-edge');
const loadBar = document.querySelector('#load-bar');
const newTab = document.querySelector('#new-tab');
const extensions = document.querySelector('#extensions');
const appMenu = document.querySelector('#app-menu');
const browserChrome = document.querySelector('.browser-chrome');
const zoomIndicator = document.querySelector('#zoom-indicator');
const controlPage = document.querySelector('#control-page');
const closeControlPage = document.querySelector('#close-control-page');
const controlSections = {
  history: document.querySelector('#history-section'),
  activity: document.querySelector('#activity-section'),
  downloads: document.querySelector('#downloads-section'),
  bookmarks: document.querySelector('#bookmarks-section'),
  notes: document.querySelector('#notes-section'),
  passwords: document.querySelector('#passwords-section'),
  appearance: document.querySelector('#appearance-section'),
  themes: document.querySelector('#themes-section'),
  fonts: document.querySelector('#fonts-section'),
  search: document.querySelector('#search-section'),
  startup: document.querySelector('#startup-section'),
  profiles: document.querySelector('#profiles-section'),
  lock: document.querySelector('#lock-section'),
  'bookmark-settings': document.querySelector('#bookmark-settings-section'),
  blocker: document.querySelector('#blocker-section'),
  privacy: document.querySelector('#privacy-section'),
  extensions: document.querySelector('#extensions-section'),
  about: document.querySelector('#about-section')
};
const cookiePolicyChoices = document.querySelectorAll('input[name="cookie-policy"]');
const clearOnQuit = document.querySelector('#clear-on-quit');
const siteDataSummary = document.querySelector('#site-data-summary');
const siteDataFilter = document.querySelector('#site-data-filter');
const siteDataList = document.querySelector('#site-data-list');
const deleteAllSiteData = document.querySelector('#delete-all-site-data');
const onboarding = document.querySelector('#onboarding');
const onboardingSteps = [...onboarding.querySelectorAll('.onboarding-step')];
const onboardingDots = onboarding.querySelector('.onboarding-dots');
const onboardingSkip = document.querySelector('#onboarding-skip');
const onboardingBack = document.querySelector('#onboarding-back');
const onboardingNext = document.querySelector('#onboarding-next');
const replayOnboarding = document.querySelector('#replay-onboarding');
const bookmarkStar = document.querySelector('#bookmark-star');
const downloadsButton = document.querySelector('#downloads-button');
const findBar = document.querySelector('#find-bar');
const findInput = document.querySelector('#find-input');
const findCount = document.querySelector('#find-count');
const historySearch = document.querySelector('#history-search');
const historyList = document.querySelector('#history-list');
const bookmarksSearch = document.querySelector('#bookmarks-search');
const bookmarksList = document.querySelector('#bookmarks-list');
const notesNav = document.querySelector('#notes-nav');
const notesSearch = document.querySelector('#notes-search');
const notesList = document.querySelector('#notes-list');
const downloadsList = document.querySelector('#downloads-list');
const bookmarksBar = document.querySelector('#bookmarks-bar');
const bookmarksBarItems = document.querySelector('#bookmarks-bar-items');
const tabLayoutChoices = document.querySelectorAll('input[name="tab-layout"]');
const showBookmarksBar = document.querySelector('#show-bookmarks-bar');
const openBookmarksInNewTab = document.querySelector('#open-bookmarks-in-new-tab');
const bookmarkTransferFeedback = document.querySelector('#bookmark-transfer-feedback');
const bookmarkCount = document.querySelector('#bookmark-count');
const preferenceControls = document.querySelectorAll('[data-preference]');
const controlNav = document.querySelectorAll('.control-nav');
const loadExtension = document.querySelector('#load-extension');
const extensionList = document.querySelector('#extension-list');
const extensionFeedback = document.querySelector('#extension-feedback');
const openChromeWebStore = document.querySelector('#open-chrome-web-store');
const chromeWebStoreLink = document.querySelector('#chrome-web-store-link');
const installFromChromeWebStore = document.querySelector('#install-from-chrome-web-store');
const glassOpacity = document.querySelector('#glass-opacity');
const glassOpacityValue = document.querySelector('#glass-opacity-value');
const themeChoices = document.querySelectorAll('input[name="theme"]');
const searchEngine = document.querySelector('#search-engine');
const themePreview = document.querySelector('#theme-preview');
const themeCurrentName = document.querySelector('#theme-current-name');
const themeCurrentDetail = document.querySelector('#theme-current-detail');
const themeColorPresets = document.querySelector('#theme-color-presets');
const themeCustomColor = document.querySelector('#theme-custom-color');
const themeGallery = document.querySelector('#theme-gallery');
const themeFeedback = document.querySelector('#theme-feedback');
let currentTheme = null;

let state = { activeTabId: null, tabs: [] };
let appearanceSaveTimer;
let siteData = [];
let onboardingStep = 0;
let currentSection = null;
let layoutPreferences = { tabLayout: 'horizontal', showBookmarksBar: false, openBookmarksInNewTab: false };

function activeTab() {
  return state.tabs.find((tab) => tab.id === state.activeTabId);
}

function chromeTab() {
  return state.tabs.find((tab) => tab.id === state.focusedTabId) || activeTab();
}

// Tab updates arrive many times a second while pages load. Writing a value that is already
// there still dirties layout (and wakes the glass observer), so only write real changes.
function setText(node, text) {
  if (node.textContent !== text) node.textContent = text;
}

function setAttr(node, name, value) {
  if (node.getAttribute(name) !== value) node.setAttribute(name, value);
}

function setProp(node, name, value) {
  if (node[name] !== value) node[name] = value;
}

function render(nextState) {
  if (!nextState || !Array.isArray(nextState.tabs)) return;
  state = nextState;
  const active = chromeTab();
  // Keep close-button nodes stable when loading/title events update the strip.
  // Replacing a pressed button between pointerdown and click loses the click.
  const existing = new Map([...tabStrip.querySelectorAll('.tab')].map((node) => [node.dataset.tabId, node]));
  const ordered = state.tabs.map((tab) => {
    const node = existing.get(tab.id) || makeTab(tab);
    existing.delete(tab.id);
    updateTabNode(node, tab);
    const selected = tab.id === state.activeTabId;
    node.classList.toggle('active', selected);
    node.classList.toggle('focused', tab.id === state.focusedTabId);
    node.classList.toggle('split', Boolean(tab.split));
    node.classList.toggle('loading', Boolean(tab.isLoading));
    setAttr(node, 'aria-selected', String(selected));
    setProp(node, 'tabIndex', selected ? 0 : -1);
    setProp(node, 'title', tab.title);
    setText(node.querySelector('.tab-title'), tab.title);
    setAttr(node.querySelector('.tab-close'), 'aria-label', `Close ${tab.title}`);
    return node;
  });
  for (const node of existing.values()) node.remove();
  // Move only the nodes that are out of order; the new-tab button stays after the last tab
  // and anything in front of the tabs (spaces) stays put.
  let slot = tabStrip.querySelector(':scope > .tab') || newTab;
  for (const node of ordered) {
    if (node === slot) slot = node.nextElementSibling || newTab;
    else tabStrip.insertBefore(node, slot);
  }

  const loading = Boolean(active?.isLoading);
  syncLoadBar(loading);
  setProp(savePage, 'disabled', !active || active.isInternal || !active.url);
  addressForm.classList.toggle('loading', loading);
  setText(reload, loading ? '✕' : '↻');
  reload.classList.toggle('stop', loading);
  setAttr(reload, 'aria-label', loading ? 'Stop loading' : 'Reload');
  setProp(reload, 'title', loading ? 'Stop' : 'Reload');
  setProp(back, 'disabled', !active?.canGoBack);
  setProp(forward, 'disabled', !active?.canGoForward);
  const zoom = active?.zoom || 100;
  setProp(zoomIndicator, 'hidden', zoom === 100);
  setText(zoomIndicator, `${zoom}%`);
  setAttr(zoomIndicator, 'aria-label', `Zoom ${zoom}%. Reset to 100%`);
  setProp(bookmarkStar, 'hidden', !active || active.isInternal || !active.url);
  bookmarkStar.classList.toggle('active', Boolean(active?.bookmarked));
  setAttr(bookmarkStar, 'aria-pressed', String(Boolean(active?.bookmarked)));
  setAttr(bookmarkStar, 'aria-label', active?.bookmarked ? 'Remove bookmark' : 'Bookmark this tab');
  setProp(bookmarkStar, 'title', active?.bookmarked ? 'Remove bookmark (⌘D)' : 'Bookmark this tab (⌘D)');
  if (document.activeElement !== address) {
    setProp(address, 'value', active?.isInternal ? '' : active?.url || '');
  }
  setProp(document, 'title', document.documentElement.dataset.locked === 'true'
    ? 'Artemis Browser — Locked'
    : active?.title ? `${active.title} — Artemis Browser` : 'Artemis Browser');
  renderSplit();
}

/*
 * Split view: each side gets its own address bar and close button, drawn in the strip that
 * the main process leaves free above both panes (SPLIT_HEADER_HEIGHT in main.cjs).
 */
const splitBar = document.querySelector('#split-bar');
const splitPanes = new Map();

function hostMark(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '').charAt(0).toUpperCase() || '•';
  } catch {
    return '•';
  }
}

function makeSplitPane(id) {
  const root = element('div', 'split-pane');
  root.dataset.tabId = id;
  root.setAttribute('role', 'group');
  const mark = element('span', 'split-pane-mark');
  mark.setAttribute('aria-hidden', 'true');
  const form = element('form', 'split-pane-form');
  const input = document.createElement('input');
  input.className = 'split-pane-address';
  input.type = 'text';
  input.inputMode = 'url';
  input.autocomplete = 'off';
  input.spellcheck = false;
  form.append(input);
  const close = element('button', 'split-pane-close', '×');
  close.type = 'button';
  root.append(mark, form, close);

  const pane = { id, root, mark, form, input, close, url: '' };
  attachOmnibox(input, form, (value) => window.artemis.navigateTab(id, value));
  input.addEventListener('focus', () => {
    window.artemis.focusPane(id, true);
    input.select();
  });
  selectOnFirstClick(input);
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || suggestItems.length) return;
    event.preventDefault();
    input.value = pane.url;
    input.blur();
  });
  close.addEventListener('click', () => window.artemis.closeTab(id));
  // Clicking the bar around the field puts the keyboard in that side's page.
  root.addEventListener('mousedown', (event) => {
    if (event.target.closest('input, button')) return;
    event.preventDefault();
    window.artemis.focusPane(id);
  });
  return pane;
}

function updateSplitPane(pane, tab, index) {
  const side = index === 0 ? 'left' : 'right';
  const title = tab?.title || 'New Tab';
  pane.url = tab && !tab.isInternal ? tab.url || '' : '';
  pane.root.classList.toggle('focused', tab?.id === state.focusedTabId);
  pane.root.classList.toggle('loading', Boolean(tab?.isLoading));
  setAttr(pane.root, 'aria-label', `${side === 'left' ? 'Left' : 'Right'} side: ${title}`);
  setText(pane.mark, pane.url ? hostMark(pane.url) : '⌂');
  setAttr(pane.input, 'aria-label', `Search or enter website for the ${side} side`);
  setAttr(pane.input, 'placeholder', address.placeholder || 'Search or enter website');
  setProp(pane.input, 'title', title);
  if (document.activeElement !== pane.input) setProp(pane.input, 'value', pane.url);
  setAttr(pane.close, 'aria-label', `Close ${title}`);
  setProp(pane.close, 'title', `Close this side (${title})`);
}

function renderSplit() {
  const ids = state.activeTabId && state.splitTabId ? [state.activeTabId, state.splitTabId] : [];
  const tabs = ids.map((id) => state.tabs.find((tab) => tab.id === id));
  const on = tabs.length === 2 && tabs.every(Boolean);
  setAttr(document.documentElement, 'data-split', on ? 'on' : 'off');
  setProp(splitBar, 'hidden', !on);
  for (const [id, pane] of splitPanes) {
    if (on && ids.includes(id)) continue;
    pane.root.remove();
    splitPanes.delete(id);
  }
  if (!on) return;
  const nodes = tabs.map((tab, index) => {
    const pane = splitPanes.get(tab.id) || makeSplitPane(tab.id);
    splitPanes.set(tab.id, pane);
    updateSplitPane(pane, tab, index);
    return pane.root;
  });
  if (splitBar.firstElementChild !== nodes[0] || splitBar.lastElementChild !== nodes[1]) splitBar.replaceChildren(...nodes);
}

window.artemis.onSplitAddressFocus((id) => {
  const pane = splitPanes.get(id);
  if (!pane) return;
  pane.input.focus();
  pane.input.select();
});

const SPEAKER_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path class="wave" d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/><path class="mute" d="m15.5 9.5 5 5m0-5-5 5"/></svg>';

function updateTabNode(node, tab) {
  node.classList.toggle('pinned', Boolean(tab.pinned));
  node.classList.toggle('audible', Boolean(tab.audible));
  node.classList.toggle('muted', Boolean(tab.muted));
  const dot = node.querySelector('.tab-dot');
  const mark = tab.pinned ? (tab.title || 'Tab').trim().charAt(0).toUpperCase() : '';
  dot.textContent = mark;
  dot.hidden = !mark;
  const audio = node.querySelector('.tab-audio');
  audio.hidden = !tab.audible && !tab.muted;
  audio.setAttribute('aria-label', tab.muted ? 'Unmute tab' : 'Mute tab');
  audio.title = tab.muted ? 'Unmute tab' : 'Mute tab';
}

function makeTab(tab) {
  const element = document.createElement('div');
  element.dataset.tabId = tab.id;
  element.setAttribute('role', 'tab');
  element.setAttribute('aria-selected', String(tab.id === state.activeTabId));
  element.tabIndex = tab.id === state.activeTabId ? 0 : -1;
  element.className = `tab${tab.id === state.activeTabId ? ' active' : ''}`;
  element.title = tab.title;

  const dot = document.createElement('span');
  dot.className = 'tab-dot';
  dot.hidden = true;
  const buffer = document.createElement('span');
  buffer.className = 'tab-buffer';
  buffer.setAttribute('aria-hidden', 'true');
  const title = document.createElement('span');
  title.className = 'tab-title';
  title.textContent = tab.title;
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'tab-close';
  close.textContent = '×';
  close.setAttribute('aria-label', `Close ${tab.title}`);

  const audio = document.createElement('button');
  audio.type = 'button';
  audio.className = 'tab-audio';
  audio.hidden = true;
  audio.innerHTML = SPEAKER_ICON;
  audio.addEventListener('click', (event) => {
    event.stopPropagation();
    window.artemis.toggleMute(tab.id);
  });

  element.append(dot, title, audio, close, buffer);
  element.addEventListener('click', () => {
    window.artemis.activateTab(tab.id);
    concealVerticalTabs();
  });
  element.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    window.artemis.tabContextMenu(tab.id);
  });
  element.addEventListener('auxclick', (event) => {
    if (event.button === 1) window.artemis.closeTab(tab.id);
  });
  element.addEventListener('keydown', (event) => {
    if (event.target !== element) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      window.artemis.activateTab(tab.id);
      concealVerticalTabs();
    }
  });
  close.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    window.artemis.closeTab(tab.id);
  });
  return element;
}

/*
 * One suggestion panel serves whichever address field has focus: the toolbar's, or the one
 * above either side of a split view. `omnibox` names that field and how it navigates.
 */
let suggestItems = [];
let suggestIndex = -1;
let suggestToken = 0;
let suggestTimer;
let suggestPanelShown = false;
const omnibox = { input: address, form: addressForm, go: (value) => window.artemis.navigate(value) };

function hideSuggestions() {
  clearTimeout(suggestTimer);
  suggestToken += 1;
  if (!suggestItems.length && suggestIndex === -1 && !suggestPanelShown) return;
  suggestItems = [];
  suggestIndex = -1;
  suggestPanelShown = false;
  window.artemis.suggestPanel(null);
}

function highlightedSuggestion() {
  return suggestIndex >= 0 ? suggestItems[suggestIndex] : null;
}

function suggestionAnchor() {
  const rect = omnibox.form.getBoundingClientRect();
  const root = getComputedStyle(document.documentElement);
  const form = getComputedStyle(omnibox.form);
  const parsedRadius = parseFloat(form.borderRadius);
  const radius = Math.min(Number.isFinite(parsedRadius) ? parsedRadius : 18, rect.height / 2);
  return {
    x: rect.left,
    y: rect.top,
    width: rect.width,
    height: rect.height,
    // A bottom toolbar opens the panel upwards; a split pane's bar always opens downwards.
    above: omnibox.input === address && document.documentElement.dataset.addressBar === 'bottom',
    look: {
      tint: root.getPropertyValue('--pane-tint').trim() || '198, 200, 206',
      radius,
      color: root.getPropertyValue('--text-primary').trim(),
      muted: root.getPropertyValue('--text-secondary').trim()
    }
  };
}

function paintSuggestions() {
  if (!suggestItems.length) {
    hideSuggestions();
    return;
  }
  suggestPanelShown = true;
  window.artemis.suggestPanel({ items: suggestItems, index: suggestIndex, anchor: suggestionAnchor() });
}

function scheduleSuggestions() {
  clearTimeout(suggestTimer);
  const { input } = omnibox;
  const query = input.value.trim();
  if (!query || document.activeElement !== input) {
    hideSuggestions();
    return;
  }
  suggestTimer = setTimeout(async () => {
    const token = ++suggestToken;
    const result = await window.artemis.suggest(query);
    if (token !== suggestToken || omnibox.input !== input || document.activeElement !== input || input.value.trim() !== query) return;
    suggestItems = Array.isArray(result?.items) ? result.items : [];
    suggestIndex = -1;
    paintSuggestions();
  }, 160);
}

function submitOmnibox(input, go) {
  const picked = omnibox.input === input ? highlightedSuggestion() : null;
  const value = picked ? (picked.kind === 'history' ? picked.url : picked.title) : input.value.trim();
  hideSuggestions();
  if (value) go(value);
  input.blur();
}

// A click places the caret after the focus event, so select the whole address when the
// click that focused the field is released, unless the click dragged out its own selection.
function selectOnFirstClick(input) {
  let selectOnRelease = false;
  input.addEventListener('mousedown', () => {
    selectOnRelease = document.activeElement !== input;
  });
  input.addEventListener('mouseup', (event) => {
    if (!selectOnRelease) return;
    selectOnRelease = false;
    if (input.selectionStart !== input.selectionEnd) return;
    event.preventDefault();
    input.select();
  });
}

function attachOmnibox(input, form, go) {
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    submitOmnibox(input, go);
  });
  input.addEventListener('focus', () => {
    if (omnibox.input !== input) hideSuggestions();
    Object.assign(omnibox, { input, form, go });
    scheduleSuggestions();
  });
  input.addEventListener('input', () => {
    if (omnibox.input === input) scheduleSuggestions();
  });
  input.addEventListener('keydown', (event) => {
    if (omnibox.input !== input || !suggestItems.length) return;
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
  input.addEventListener('blur', () => setTimeout(() => {
    if (omnibox.input === input && document.activeElement !== input) hideSuggestions();
  }, 120));
}

attachOmnibox(address, addressForm, (value) => window.artemis.navigate(value));
selectOnFirstClick(address);
window.addEventListener('resize', () => {
  if (suggestItems.length) paintSuggestions();
});
window.artemis.onSuggestionChosen((item) => {
  const value = item?.kind === 'history' ? item.url : item?.title;
  const { input, go } = omnibox;
  hideSuggestions();
  if (value) go(value);
  input.blur();
});

newTab.addEventListener('click', () => {
  window.artemis.newTab();
  concealVerticalTabs();
});
back.addEventListener('click', () => window.artemis.back());
forward.addEventListener('click', () => window.artemis.forward());
reload.addEventListener('click', () => {
  if (reload.classList.contains('stop')) window.artemis.stop();
  else window.artemis.reload();
});
home.addEventListener('click', () => window.artemis.home());
copyPage.addEventListener('click', () => flashToolbarAction(copyPage, () => window.artemis.copyPage()));
pastePage.addEventListener('click', () => flashToolbarAction(pastePage, () => window.artemis.pastePage()));
screenshotPage.addEventListener('click', () => flashToolbarAction(screenshotPage, () => window.artemis.screenshotPage()));
savePage.addEventListener('click', () => flashToolbarAction(savePage, () => window.artemis.savePage()));
// The tabs button keeps the sidebar out until it is used; hovering the window's left edge
// shows it only while the pointer stays on it (the main process watches the pointer).
tabsToggle.addEventListener('click', () => {
  if (tabsRevealed) concealVerticalTabs();
  else revealVerticalTabs('pinned');
});
tabEdge.addEventListener('mouseenter', () => {
  clearTimeout(revealIntentTimer);
  // A short pause, so sweeping the pointer past the edge doesn't open the sidebar.
  revealIntentTimer = setTimeout(() => revealVerticalTabs('hover'), 70);
});
tabEdge.addEventListener('mouseleave', () => clearTimeout(revealIntentTimer));
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && tabsRevealed && !event.defaultPrevented) concealVerticalTabs();
});
window.artemis.onSidebarConceal(concealVerticalTabs);
extensions.addEventListener('click', () => window.artemis.openControlPage('extensions'));
appMenu.addEventListener('click', () => {
  const { x, y, width, height } = appMenu.getBoundingClientRect();
  window.artemis.toggleAppMenu({ x, y, width, height });
});
zoomIndicator.addEventListener('click', () => window.artemis.resetZoom());
closeControlPage.addEventListener('click', () => window.artemis.closeControlPage());

// Native drag areas handle their own double-clicks; this covers the remaining
// non-interactive spots that are excluded from dragging.
browserChrome.addEventListener('dblclick', (event) => {
  if (event.target.closest('button, input, select, a, form, .tab')) return;
  window.artemis.titleBarDoubleClick();
});

cookiePolicyChoices.forEach((choice) => {
  choice.addEventListener('change', async () => {
    if (!choice.checked) return;
    applyPrivacy(await window.artemis.setCookiePolicy(choice.value));
  });
});

clearOnQuit.addEventListener('change', async () => {
  applyPrivacy(await window.artemis.setClearOnQuit(clearOnQuit.checked));
});

siteDataFilter.addEventListener('input', () => renderSiteData(siteData));

onboardingNext.addEventListener('click', () => {
  if (onboardingStep === onboardingSteps.length - 1) finishOnboarding();
  else goToOnboardingStep(onboardingStep + 1);
});
onboardingBack.addEventListener('click', () => goToOnboardingStep(onboardingStep - 1));
onboardingSkip.addEventListener('click', finishOnboarding);
replayOnboarding.addEventListener('click', async () => {
  if (await window.artemis.openOnboarding()) showOnboarding();
});

const onboardingSetters = {
  'ob-theme': (value) => window.artemis.setTheme(value),
  'ob-pane-color': (value) => window.artemis.setPaneColor(value),
  'ob-search': (value) => window.artemis.setSearchEngine(value)
};
onboarding.addEventListener('change', async (event) => {
  const { name, value, checked } = event.target;
  if (!checked) return;
  if (name === 'ob-cookie') {
    applyPrivacy(await window.artemis.setCookiePolicy(value));
    return;
  }
  if (!onboardingSetters[name]) return;
  if (name === 'ob-theme') applyTheme(value);
  if (name === 'ob-pane-color') ArtemisThemes.applyColor(document.documentElement, { color: value });
  await onboardingSetters[name](value);
  await restoreAppearance();
});

deleteAllSiteData.addEventListener('click', async () => {
  const result = await window.artemis.deleteAllSiteData();
  renderSiteData(result.sites);
});

controlNav.forEach((button) => {
  button.addEventListener('click', () => selectControlSection(button.dataset.section));
});

loadExtension.addEventListener('click', async () => {
  extensionFeedback.textContent = 'Choose an extension folder…';
  const result = await window.artemis.loadExtension();
  if (result.canceled) extensionFeedback.textContent = '';
  else if (result.error) extensionFeedback.textContent = `Couldn’t load extension: ${result.error}`;
  else extensionFeedback.textContent = 'Extension loaded.';
  renderExtensions(result.extensions);
});

openChromeWebStore.addEventListener('click', () => window.artemis.openChromeWebStore());

installFromChromeWebStore.addEventListener('click', async () => {
  const value = chromeWebStoreLink.value.trim();
  if (!value) {
    extensionFeedback.textContent = 'Paste a Chrome Web Store listing URL or extension ID first.';
    chromeWebStoreLink.focus();
    return;
  }
  installFromChromeWebStore.disabled = true;
  extensionFeedback.textContent = 'Downloading from Chrome Web Store…';
  const result = await window.artemis.installFromChromeWebStore(value);
  installFromChromeWebStore.disabled = false;
  if (result.error) extensionFeedback.textContent = `Couldn’t install extension: ${result.error}`;
  else {
    extensionFeedback.textContent = `${result.installed} installed.`;
    chromeWebStoreLink.value = '';
  }
  renderExtensions(result.extensions);
});

glassOpacity.addEventListener('input', () => {
  applyGlassOpacity(glassOpacity.value);
  window.clearTimeout(appearanceSaveTimer);
  appearanceSaveTimer = window.setTimeout(() => {
    window.artemis.setGlassOpacity(glassOpacity.value);
  }, 160);
});

themeChoices.forEach((choice) => {
  choice.addEventListener('change', async () => {
    if (!choice.checked) return;
    applyTheme(choice.value);
    await window.artemis.setTheme(choice.value);
  });
});

searchEngine.addEventListener('change', async () => {
  const appearance = await window.artemis.setSearchEngine(searchEngine.value);
  applySearchEngine(appearance.searchEngine);
});

function paintLogos(theme) {
  const scene = ArtemisThemes.logoScene(theme);
  for (const logo of document.querySelectorAll('.artemis-logo')) {
    if (scene) logo.style.background = scene;
    else logo.style.removeProperty('background');
  }
}

function applyProfileTheme(theme) {
  if (!theme) return;
  currentTheme = theme;
  const root = document.documentElement;
  ArtemisThemes.applyColor(root, theme);
  paintLogos(theme);
  const webStore = theme.webStore;
  if (webStore) {
    root.dataset.themeFrame = webStore.frameDark ? 'dark' : 'light';
    root.dataset.themeToolbar = webStore.toolbarDark ? 'dark' : 'light';
    root.style.setProperty('--theme-frame-color', webStore.frame);
    root.style.setProperty('--theme-toolbar-color', webStore.toolbar);
    root.style.setProperty('--theme-frame-image', webStore.frameImage ? `url("${webStore.frameImage}")` : 'none');
  } else {
    delete root.dataset.themeFrame;
    delete root.dataset.themeToolbar;
    for (const property of ['--theme-frame-color', '--theme-toolbar-color', '--theme-frame-image']) root.style.removeProperty(property);
  }
  if (currentSection === 'themes') renderThemes();
}

function themeTile({ label, selected, onSelect, background, image, className = '' }) {
  const tile = element('button', `theme-tile ${className}`.trim());
  tile.type = 'button';
  tile.setAttribute('role', 'radio');
  tile.setAttribute('aria-checked', String(selected));
  tile.title = label;
  const swatch = element('span', 'theme-tile-art');
  if (background) swatch.style.background = background;
  if (image) swatch.style.backgroundImage = `url("${image}")`;
  tile.append(swatch, element('span', 'theme-tile-label', label));
  tile.addEventListener('click', async () => {
    themeFeedback.textContent = '';
    tile.classList.add('busy');
    try {
      await onSelect();
    } finally {
      tile.classList.remove('busy');
    }
  });
  return tile;
}

function describeTheme(theme) {
  if (theme.webStore) return { name: theme.webStore.name, detail: 'From the Chrome Web Store. Choosing a color or background replaces it.' };
  const background = theme.background;
  if (background?.kind === 'gallery') {
    return { name: ArtemisThemes.GALLERY.find((item) => item.id === background.id)?.name || 'Artemis theme', detail: 'From the Artemis collection.' };
  }
  if (background?.kind === 'image') {
    return { name: background.name || 'Your image', detail: background.source === 'macos' ? 'macOS wallpaper with a matching frame color.' : 'Your own image with a matching frame color.' };
  }
  if (theme.color !== 'graphite') return { name: 'Custom color', detail: 'A tinted frame over clear Liquid Glass.' };
  return { name: 'Default', detail: 'Clear Liquid Glass.' };
}

function renderThemes() {
  const theme = currentTheme;
  if (!theme) return;
  controlSections.themes.classList.toggle('themes-unavailable', Boolean(theme.unavailable));
  const { name, detail } = theme.unavailable
    ? { name: 'Private window', detail: 'Private windows keep their own look. Open a normal window to change this profile’s theme.' }
    : describeTheme(theme);
  themeCurrentName.textContent = name;
  themeCurrentDetail.textContent = detail;
  const page = ArtemisThemes.newTabBackground(theme);
  themePreview.style.setProperty('--preview-page', page?.css || 'none');
  themePreview.style.setProperty('--preview-color', theme.webStore?.frame || ArtemisThemes.colorHex(theme.color));
  themePreview.dataset.hasPage = String(Boolean(page));
  themePreview.dataset.webStore = String(Boolean(theme.webStore));

  const presets = Object.keys(ArtemisThemes.COLOR_PRESETS);
  themeColorPresets.replaceChildren(...presets.map((color) => {
    const label = element('label', 'pane-color-choice');
    label.title = color[0].toUpperCase() + color.slice(1);
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = 'theme-color';
    input.value = color;
    input.checked = !theme.webStore && theme.color === color;
    input.addEventListener('change', () => window.artemis.setThemeColor(color));
    const swatch = element('span', 'pane-swatch');
    swatch.dataset.color = color;
    label.append(input, swatch, element('span', 'visually-hidden', label.title));
    return label;
  }));
  const custom = !presets.includes(theme.color);
  themeCustomColor.value = ArtemisThemes.colorHex(theme.color);
  themeCustomColor.closest('.custom-color-choice').classList.toggle('selected', custom);
  themeCustomColor.closest('.custom-color-choice').style.setProperty('--custom-color', custom ? ArtemisThemes.colorHex(theme.color) : 'transparent');

  const background = theme.webStore ? null : theme.background;
  themeGallery.replaceChildren(
    themeTile({ label: 'None', className: 'theme-tile-none', selected: !theme.webStore && !background, onSelect: () => window.artemis.clearThemeBackground() }),
    themeTile({
      label: background?.kind === 'image' && background.source === 'upload' ? 'Your image' : 'Upload an image',
      className: 'theme-tile-upload',
      image: background?.kind === 'image' && background.source === 'upload' ? background.image : null,
      selected: background?.kind === 'image' && background.source === 'upload',
      onSelect: async () => {
        const result = await window.artemis.uploadThemeImage();
        if (result?.error) themeFeedback.textContent = result.error;
      }
    }),
    ...ArtemisThemes.GALLERY.map((item) => themeTile({
      label: item.name,
      background: item.background,
      selected: background?.kind === 'gallery' && background.id === item.id,
      onSelect: () => window.artemis.setThemeGallery(item.id)
    }))
  );
}

async function refreshThemes() {
  applyProfileTheme(await window.artemis.getTheme());
  renderThemes();
}

let customColorTimer;
themeCustomColor.addEventListener('input', () => {
  ArtemisThemes.applyColor(document.documentElement, { color: themeCustomColor.value });
  clearTimeout(customColorTimer);
  customColorTimer = setTimeout(() => window.artemis.setThemeColor(themeCustomColor.value.toLowerCase()), 200);
});
document.querySelector('#theme-store').addEventListener('click', () => window.artemis.openThemeStore());
document.querySelector('#theme-reset').addEventListener('click', () => window.artemis.resetTheme());
document.querySelectorAll('[data-open-section]').forEach((button) => {
  button.addEventListener('click', () => selectControlSection(button.dataset.openSection));
});
window.artemis.onThemeChanged(applyProfileTheme);
window.artemis.getTheme().then(applyProfileTheme);

function applyGlassOpacity(value) {
  const opacity = Number(value);
  const min = Number(glassOpacity.min);
  const max = Number(glassOpacity.max);
  const progress = ((opacity - min) / (max - min)) * 100;
  document.documentElement.style.setProperty('--glass-opacity', `${opacity / 100}`);
  glassOpacity.value = String(opacity);
  glassOpacity.style.setProperty('--range-progress', `${progress}%`);
  glassOpacityValue.textContent = `${opacity}%`;
}

async function restoreAppearance() {
  const appearance = await window.artemis.getAppearance();
  applyGlassOpacity(appearance.glassOpacity);
  applyTheme(appearance.theme || 'system');
  applySearchEngine(appearance.searchEngine || 'google');
  applyLayoutPreferences(appearance);
  themeChoices.forEach((choice) => {
    choice.checked = choice.value === (appearance.theme || 'system');
  });
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
}

function applySearchEngine(engine) {
  searchEngine.value = engine;
  const name = searchEngine.selectedOptions[0]?.textContent || 'the web';
  address.placeholder = `Search ${name} or enter website`;
}

function openControlPage(section) {
  controlPage.hidden = false;
  document.documentElement.dataset.controlPage = 'open';
  selectControlSection(section);
}

function hideControlPage() {
  controlPage.hidden = true;
  document.documentElement.dataset.controlPage = 'closed';
  currentSection = null;
}

function selectControlSection(section) {
  const selected = Object.hasOwn(controlSections, section) ? section : 'appearance';
  for (const [name, element] of Object.entries(controlSections)) element.hidden = name !== selected;
  controlNav.forEach((button) => button.classList.toggle('active', button.dataset.section === selected));
  if (selected === 'extensions') refreshExtensions();
  if (selected === 'privacy') refreshPrivacy();
  if (selected === 'blocker') refreshBlocker();
  if (selected === 'about') refreshAbout();
  if (selected === 'profiles') refreshProfiles();
  if (selected === 'themes') refreshThemes();
  if (selected === 'lock') window.artemis.getLock().then(renderLockSettings);
  if (selected === 'notes') notesNav.hidden = false;
  if (selected === 'passwords') window.artemis.getPasswordState().then(renderPasswords);
  currentSection = selected;
  refreshLibrary(selected);
  if (selected === 'activity') loadActivity();
}

let activityRange = 'day';
let activityRequest = 0;

async function loadActivity() {
  const body = document.querySelector('#activity-body');
  const summary = document.querySelector('#activity-summary');
  const chart = document.querySelector('#activity-chart');
  const enabled = latestAppearance?.activityDashboard !== false;
  if (body) body.hidden = !enabled;
  if (!enabled || !chart) return;
  // Switching the period keeps the last charts on screen, dimmed, until the new numbers land.
  const request = ++activityRequest;
  body.classList.add('refreshing');
  const report = await window.artemis.getActivity(activityRange);
  if (request !== activityRequest) return;
  body.classList.remove('refreshing');
  if (!report || report.enabled === false) {
    if (body) body.hidden = true;
    return;
  }
  if (report.private) {
    summary.textContent = 'A private window doesn’t keep an activity dashboard.';
    chart.replaceChildren();
    renderActivityShare(null);
    return;
  }
  const count = report.sites?.length || 0;
  summary.textContent = report.total
    ? `${report.total.toLocaleString()} ${report.total === 1 ? 'visit' : 'visits'} in this period. The chart shows your ${count} most opened ${count === 1 ? 'website' : 'websites'}.`
    : 'No visits in this period.';
  chart.replaceChildren(...(report.sites || []).map((site) => {
    const row = element('div', 'activity-row');
    row.append(element('span', 'activity-site', site.site));
    const track = element('div', 'activity-track');
    const bar = element('span', 'activity-bar');
    bar.style.width = `${Math.max(6, Math.round((site.share || 0) * 100))}%`;
    track.append(bar, element('span', 'activity-tip', `${Number(site.visits).toLocaleString()} ${site.visits === 1 ? 'visit' : 'visits'}`));
    row.append(track);
    return row;
  }));
  renderActivityShare(report);
}

/*
 * Share of visits as a pie (a ring, with the period's total in the middle). Five named sites
 * at most, the rest folded into "Other", so every slice stays readable. Slices run largest
 * first in the fixed categorical order, and the legend beside it lists every name and figure,
 * so nothing depends on telling colors apart or on hovering.
 */
const ACTIVITY_SLICES = 5;
const SVG_NS = 'http://www.w3.org/2000/svg';

function visitsLabel(visits) {
  return `${Number(visits).toLocaleString()} ${visits === 1 ? 'visit' : 'visits'}`;
}

function percentLabel(share) {
  const percent = share * 100;
  return `${percent < 1 ? '<1' : percent < 10 ? percent.toFixed(1).replace(/\.0$/, '') : Math.round(percent)}%`;
}

function activitySlices(report) {
  const total = Number(report?.total) || 0;
  const sites = Array.isArray(report?.sites) ? report.sites : [];
  if (!total) return [];
  const named = sites.slice(0, ACTIVITY_SLICES).map((site, index) => ({
    label: site.site,
    visits: Number(site.visits) || 0,
    tone: `slot-${index + 1}`
  }));
  const other = total - named.reduce((sum, slice) => sum + slice.visits, 0);
  if (other > 0) {
    const more = Math.max(0, (Number(report.siteCount) || sites.length) - named.length);
    named.push({ label: 'Other', detail: more ? `${more.toLocaleString()} more ${more === 1 ? 'site' : 'sites'}` : '', visits: other, tone: 'other' });
  }
  return named.map((slice) => ({ ...slice, share: slice.visits / total }));
}

// An annular sector with a constant gap between neighbours, so the background separates slices.
function ringSlice(start, end, outer, inner, gap) {
  const center = 100;
  const point = (radius, angle) => `${(center + radius * Math.cos(angle)).toFixed(2)} ${(center + radius * Math.sin(angle)).toFixed(2)}`;
  const outerPad = Math.min(gap / 2 / outer, (end - start) / 4);
  const innerPad = Math.min(gap / 2 / inner, (end - start) / 4);
  const outerStart = start + outerPad;
  const outerEnd = end - outerPad;
  const innerStart = start + innerPad;
  const innerEnd = end - innerPad;
  const large = outerEnd - outerStart > Math.PI ? 1 : 0;
  return [
    `M ${point(outer, outerStart)}`,
    `A ${outer} ${outer} 0 ${large} 1 ${point(outer, outerEnd)}`,
    `L ${point(inner, innerEnd)}`,
    `A ${inner} ${inner} 0 ${large} 0 ${point(inner, innerStart)}`,
    'Z'
  ].join(' ');
}

function renderActivityShare(report) {
  const section = document.querySelector('#activity-share');
  const donut = document.querySelector('#activity-donut');
  const legend = document.querySelector('#activity-legend');
  const tip = document.querySelector('#activity-donut-tip');
  if (!section || !donut || !legend) return;
  const slices = activitySlices(report);
  // One slice is a whole, not a split; the bars above already say everything.
  section.hidden = slices.length < 2;
  if (section.hidden) {
    donut.replaceChildren();
    legend.replaceChildren();
    return;
  }
  document.querySelector('#activity-donut-total').textContent = Number(report.total).toLocaleString();
  document.querySelector('#activity-donut-unit').textContent = report.total === 1 ? 'visit' : 'visits';
  donut.setAttribute('aria-label', `Share of visits: ${slices.map((slice) => `${slice.label} ${percentLabel(slice.share)}`).join(', ')}.`);

  const paths = [];
  const rows = [];
  const highlight = (index) => {
    section.classList.toggle('highlighting', index !== null);
    paths.forEach((path, pathIndex) => path.classList.toggle('lit', pathIndex === index));
    rows.forEach((row, rowIndex) => row.classList.toggle('lit', rowIndex === index));
  };
  const showTip = (slice, x, y) => {
    tip.replaceChildren(
      element('strong', 'activity-donut-tip-value', `${visitsLabel(slice.visits)} · ${percentLabel(slice.share)}`),
      element('span', 'activity-donut-tip-label', slice.detail ? `${slice.label} — ${slice.detail}` : slice.label)
    );
    tip.hidden = false;
    const box = tip.parentElement.getBoundingClientRect();
    tip.style.left = `${Math.min(Math.max(x - box.left, 8), box.width - 8)}px`;
    tip.style.top = `${y - box.top}px`;
  };
  const hideTip = () => {
    tip.hidden = true;
    highlight(null);
  };

  let angle = -Math.PI / 2;
  slices.forEach((slice, index) => {
    const sweep = slice.share * Math.PI * 2;
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', ringSlice(angle, angle + sweep, 96, 62, 2.4));
    path.setAttribute('class', `activity-slice ${slice.tone}`);
    path.setAttribute('tabindex', '0');
    path.setAttribute('role', 'img');
    path.setAttribute('aria-label', `${slice.label}: ${visitsLabel(slice.visits)}, ${percentLabel(slice.share)}`);
    const middle = angle + sweep / 2;
    path.addEventListener('pointermove', (event) => {
      highlight(index);
      showTip(slice, event.clientX, event.clientY);
    });
    path.addEventListener('pointerleave', hideTip);
    path.addEventListener('focus', () => {
      const box = donut.getBoundingClientRect();
      const scale = box.width / 200;
      highlight(index);
      showTip(slice, box.left + (100 + 79 * Math.cos(middle)) * scale, box.top + (100 + 79 * Math.sin(middle)) * scale);
    });
    path.addEventListener('blur', hideTip);
    paths.push(path);
    angle += sweep;
  });
  donut.replaceChildren(...paths);

  legend.replaceChildren(...slices.map((slice, index) => {
    const row = element('li', `activity-legend-row ${slice.tone}`);
    const swatch = element('span', 'activity-legend-swatch');
    swatch.setAttribute('aria-hidden', 'true');
    const name = element('span', 'activity-legend-name', slice.label);
    if (slice.detail) name.append(element('span', 'activity-legend-detail', slice.detail));
    row.append(swatch, name, element('span', 'activity-legend-visits', visitsLabel(slice.visits)), element('span', 'activity-legend-share', percentLabel(slice.share)));
    row.addEventListener('pointerenter', () => highlight(index));
    row.addEventListener('pointerleave', () => highlight(null));
    rows.push(row);
    return row;
  }));
}

document.querySelectorAll('[data-activity-range]').forEach((button) => {
  button.addEventListener('click', () => {
    activityRange = button.dataset.activityRange;
    document.querySelectorAll('[data-activity-range]').forEach((other) => {
      const selected = other === button;
      other.classList.toggle('active', selected);
      other.setAttribute('aria-pressed', String(selected));
    });
    loadActivity();
  });
});

function applyPrivacy(privacy) {
  if (!privacy) return;
  cookiePolicyChoices.forEach((choice) => {
    choice.checked = choice.value === privacy.cookiePolicy;
  });
  clearOnQuit.checked = privacy.clearOnQuit;
}

async function refreshPrivacy() {
  applyPrivacy(await window.artemis.getPrivacy());
  renderSiteData(await window.artemis.listSiteData());
}

const blockerLevels = document.querySelector('#blocker-levels');
const blockerEditor = document.querySelector('#blocker-editor');
const blockerEditorTitle = document.querySelector('#blocker-editor-title');
const blockerEditorDetail = document.querySelector('#blocker-editor-detail');
const blockerExtra = document.querySelector('#blocker-extra');
const blockerAllow = document.querySelector('#blocker-allow');
const blockerAllowField = document.querySelector('#blocker-allow-field');
const blockerEditFeedback = document.querySelector('#blocker-edit-feedback');
const blockerDeleteCustom = document.querySelector('#blocker-delete-custom');
const blockerAddCustom = document.querySelector('#blocker-add-custom');
const blockerCustomForm = document.querySelector('#blocker-custom-form');
const blockerCustomName = document.querySelector('#blocker-custom-name');
const blockerCustomDomains = document.querySelector('#blocker-custom-domains');
const blockerCustomFeedback = document.querySelector('#blocker-custom-feedback');
const blockerStatus = document.querySelector('#blocker-status');
let blockerState = null;
let blockerEditing = '';

function blockerText(value) {
  return String(value ?? '').replace(/[&<>"]/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[character]));
}

function blockerShield() {
  return '<svg class="blocker-mark" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.4 13 3.2v4.3c0 3.2-2.1 5.5-5 6.9-2.9-1.4-5-3.7-5-6.9V3.2Z"/></svg>';
}

function updateBlockerCount(state) {
  if (!state || !blockerStatus) return;
  const count = state.counts?.[state.level];
  const blocked = `${state.blocked} ${state.blocked === 1 ? 'request' : 'requests'} blocked since Artemis opened.`;
  blockerStatus.textContent = count
    ? `${state.levels.find((level) => level.id === state.level)?.title || 'This level'} starts from ${count} built-in domains. ${blocked}`
    : blocked;
}

function renderBlocker(state) {
  if (!state) return;
  blockerState = state;
  const cards = state.levels.map((level) => `
    <label class="blocker-card">
      <input type="radio" name="blocker-level" value="${blockerText(level.id)}" ${state.level === level.id ? 'checked' : ''} />
      <span class="blocker-card-title">${level.id === 'off' ? '' : blockerShield()}${blockerText(level.title)}</span>
      <p>${blockerText(level.detail)}</p>
      ${level.id === 'off' ? '' : `<button class="secondary-button blocker-edit" type="button" data-edit-level="${blockerText(level.id)}">Edit</button>`}
    </label>`).join('');
  const custom = (state.custom || []).map((level) => `
    <label class="blocker-card">
      <input type="radio" name="blocker-level" value="${blockerText(level.id)}" ${state.level === level.id ? 'checked' : ''} />
      <span class="blocker-card-title">${blockerShield()}${blockerText(level.name)}</span>
      <p>Blocks ${level.domains.length} ${level.domains.length === 1 ? 'domain' : 'domains'} you chose.</p>
      <button class="secondary-button blocker-edit" type="button" data-edit-level="${blockerText(level.id)}">Edit</button>
    </label>`).join('');
  blockerLevels.innerHTML = cards + custom;
  updateBlockerCount(state);
  if (blockerEditing) openBlockerEditor(blockerEditing);
}

function openBlockerEditor(id) {
  blockerEditing = id;
  blockerEditor.hidden = false;
  blockerEditFeedback.textContent = '';
  const custom = blockerState?.custom?.find((level) => level.id === id);
  blockerDeleteCustom.hidden = !custom;
  blockerAllowField.hidden = Boolean(custom);
  if (custom) {
    blockerEditorTitle.textContent = custom.name;
    blockerEditorDetail.textContent = 'Requests to these domains are blocked. The address bar itself still opens the site.';
    blockerExtra.value = custom.domains.join('\n');
    blockerAllow.value = '';
    return;
  }
  const level = blockerState?.levels?.find((item) => item.id === id);
  const edits = blockerState?.edits?.[id] || { block: [], allow: [] };
  blockerEditorTitle.textContent = `Edit ${level?.title || 'level'}`;
  blockerEditorDetail.textContent = id === 'aggressive'
    ? 'Aggressive also blocks ad, tracker, and analytics subdomains on other sites.'
    : 'Extra domains are blocked in addition to the built-in list. Allowed sites skip the blocker.';
  blockerExtra.value = (edits.block || []).join('\n');
  blockerAllow.value = (edits.allow || []).join('\n');
}

async function refreshBlocker() {
  renderBlocker(await window.artemis.getBlocker());
}

blockerLevels.addEventListener('change', async (event) => {
  if (event.target.name !== 'blocker-level') return;
  renderBlocker(await window.artemis.setBlockerLevel(event.target.value));
});
blockerLevels.addEventListener('click', async (event) => {
  const edit = event.target.closest('[data-edit-level]');
  if (!edit) return;
  event.preventDefault();
  openBlockerEditor(edit.dataset.editLevel);
});
blockerEditor.addEventListener('submit', async (event) => {
  event.preventDefault();
  const custom = blockerState?.custom?.find((level) => level.id === blockerEditing);
  if (custom) {
    const result = await window.artemis.updateBlockerLevel(custom.id, blockerExtra.value);
    if (result?.error) {
      blockerEditFeedback.textContent = result.error;
      return;
    }
    renderBlocker(result);
    blockerEditFeedback.textContent = result.ignored?.length ? `Saved. Skipped ${result.ignored.length} lines that were not domains.` : 'Saved.';
    return;
  }
  const result = await window.artemis.saveBlockerEdit(blockerEditing, blockerExtra.value, blockerAllow.value);
  renderBlocker(result);
  blockerEditFeedback.textContent = result.ignored?.length ? `Saved. Skipped ${result.ignored.length} lines that were not domains.` : 'Saved.';
});
blockerDeleteCustom.addEventListener('click', async () => {
  const result = await window.artemis.deleteBlockerLevel(blockerEditing);
  blockerEditing = '';
  blockerEditor.hidden = true;
  renderBlocker(result);
});
blockerAddCustom.addEventListener('click', () => {
  blockerCustomForm.hidden = false;
  blockerCustomName.focus();
});
blockerCustomForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const result = await window.artemis.addBlockerLevel(blockerCustomName.value, blockerCustomDomains.value);
  if (result?.error) {
    blockerCustomFeedback.textContent = result.error;
    return;
  }
  blockerCustomName.value = '';
  blockerCustomDomains.value = '';
  blockerCustomForm.hidden = true;
  blockerCustomFeedback.textContent = '';
  blockerEditing = '';
  renderBlocker(result);
});

function renderSiteData(sites) {
  siteData = sites || [];
  const total = siteData.reduce((sum, entry) => sum + entry.cookies, 0);
  siteDataSummary.textContent = siteData.length
    ? `${siteData.length} ${siteData.length === 1 ? 'site is' : 'sites are'} storing ${total} ${total === 1 ? 'cookie' : 'cookies'} on this Mac.`
    : 'No sites are storing cookies.';
  deleteAllSiteData.disabled = !siteData.length;
  siteDataFilter.hidden = siteData.length < 8;

  const query = siteDataFilter.value.trim().toLowerCase();
  const visible = query ? siteData.filter((entry) => entry.site.includes(query)) : siteData;
  siteDataList.replaceChildren(...visible.map((entry) => {
    const row = document.createElement('li');
    row.className = 'site-data-row';
    const site = document.createElement('span');
    site.className = 'site-data-name';
    site.textContent = entry.site;
    const count = document.createElement('span');
    count.className = 'site-data-count';
    count.textContent = `${entry.cookies} ${entry.cookies === 1 ? 'cookie' : 'cookies'}`;
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'site-data-remove';
    remove.textContent = 'Delete';
    remove.setAttribute('aria-label', `Delete cookies and site data for ${entry.site}`);
    remove.addEventListener('click', async () => {
      remove.disabled = true;
      renderSiteData(await window.artemis.deleteSiteData(entry.site));
    });
    row.append(site, count, remove);
    return row;
  }));
}

function checkOnboardingChoice(name, value) {
  onboarding.querySelectorAll(`input[name="${name}"]`).forEach((input) => {
    input.checked = input.value === value;
  });
}

async function showOnboarding() {
  const [appearance, privacy] = await Promise.all([window.artemis.getAppearance(), window.artemis.getPrivacy()]);
  checkOnboardingChoice('ob-theme', appearance.theme || 'system');
  checkOnboardingChoice('ob-pane-color', currentTheme?.color || 'graphite');
  checkOnboardingChoice('ob-search', appearance.searchEngine || 'google');
  checkOnboardingChoice('ob-cookie', privacy.cookiePolicy);
  onboardingDots.replaceChildren(...onboardingSteps.map(() => document.createElement('span')));
  onboarding.hidden = false;
  goToOnboardingStep(0);
}

function goToOnboardingStep(index) {
  const last = onboardingSteps.length - 1;
  onboardingStep = Math.min(Math.max(index, 0), last);
  onboardingSteps.forEach((step, stepIndex) => {
    step.hidden = stepIndex !== onboardingStep;
  });
  [...onboardingDots.children].forEach((dot, dotIndex) => dot.classList.toggle('active', dotIndex === onboardingStep));
  onboardingBack.hidden = onboardingStep === 0;
  onboardingSkip.hidden = onboardingStep === last;
  onboardingNext.textContent = onboardingStep === 0 ? 'Get Started' : onboardingStep === last ? 'Start Browsing' : 'Continue';
  onboardingNext.focus();
}

async function finishOnboarding() {
  await window.artemis.completeOnboarding();
  onboarding.hidden = true;
  address.focus();
}

let aboutInfo = null;

function aboutCheckedLabel(checkedAt) {
  if (!checkedAt) return 'Not checked yet';
  const date = new Date(checkedAt);
  if (Number.isNaN(date.getTime())) return 'Not checked yet';
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function renderAboutDetails(updates = updateState) {
  if (!aboutInfo) return;
  document.querySelector('#about-build-version').textContent = `${aboutInfo.version} (${aboutInfo.channel}) (${aboutInfo.arch})`;
  document.querySelector('#about-chromium').textContent = aboutInfo.chrome;
  document.querySelector('#about-channel').textContent = aboutInfo.channel;
  document.querySelector('#about-os').textContent = `macOS ${aboutInfo.os}`;
  document.querySelector('#about-electron').textContent = aboutInfo.electron;
  document.querySelector('#about-node').textContent = aboutInfo.node;
  document.querySelector('#about-v8').textContent = aboutInfo.v8;
  document.querySelector('#about-checked').textContent = aboutCheckedLabel(updates?.checkedAt);
  document.querySelector('#about-agent').textContent = aboutInfo.userAgent;
  document.querySelector('#about-profile').textContent = aboutInfo.profilePath;
}

async function refreshAbout() {
  aboutInfo = await window.artemis.getAbout();
  document.querySelector('#about-name').textContent = aboutInfo.name;
  document.querySelector('#about-version').textContent = `Version ${aboutInfo.version}`;
  document.querySelector('#about-arch').textContent = aboutInfo.arch;
  renderUpdates(await window.artemis.getUpdates());
  renderAboutDetails();
}

async function refreshExtensions() {
  renderExtensions(await window.artemis.listExtensions());
}

function renderExtensions(installed) {
  extensionList.replaceChildren();
  if (!installed?.length) {
    const empty = document.createElement('div');
    empty.className = 'empty-extensions';
    empty.textContent = 'No extensions are installed yet.';
    extensionList.append(empty);
    return;
  }

  installed.forEach((extension) => {
    const card = document.createElement('article');
    card.className = 'extension-card';
    const copy = document.createElement('div');
    copy.className = 'extension-card-copy';
    const name = document.createElement('h2');
    name.textContent = extension.name;
    const meta = document.createElement('p');
    meta.className = 'extension-card-meta';
    meta.textContent = `Version ${extension.version || 'unknown'}`;
    copy.append(name, meta);
    if (extension.description) {
      const description = document.createElement('p');
      description.textContent = extension.description;
      copy.append(description);
    }
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'remove-extension';
    remove.textContent = 'Remove';
    remove.addEventListener('click', async () => {
      renderExtensions(await window.artemis.removeExtension(extension.id));
      extensionFeedback.textContent = 'Extension removed.';
    });
    card.append(copy, remove);
    extensionList.append(card);
  });
}

bookmarkStar.addEventListener('click', () => window.artemis.toggleBookmark());
downloadsButton.addEventListener('click', () => window.artemis.openControlPage('downloads'));

findInput.addEventListener('input', () => window.artemis.find(findInput.value));
findInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    window.artemis.findStep(!event.shiftKey);
  } else if (event.key === 'Escape') {
    event.preventDefault();
    window.artemis.closeFind();
  }
});
document.querySelector('#find-next').addEventListener('click', () => window.artemis.findStep(true));
document.querySelector('#find-previous').addEventListener('click', () => window.artemis.findStep(false));
document.querySelector('#find-done').addEventListener('click', () => window.artemis.closeFind());

window.artemis.onFindOpen(({ query }) => {
  const reopening = findBar.hidden;
  findBar.hidden = false;
  document.documentElement.dataset.findOpen = 'on';
  if (reopening) {
    findInput.value = query || '';
    findCount.textContent = '';
    if (findInput.value) window.artemis.find(findInput.value);
  }
  findInput.focus();
  findInput.select();
});
window.artemis.onFindClose(() => {
  findBar.hidden = true;
  document.documentElement.dataset.findOpen = 'off';
  findCount.textContent = '';
});
window.artemis.onFindResult(({ matches, active }) => {
  findBar.classList.toggle('no-results', Boolean(findInput.value) && matches === 0);
  findCount.textContent = !findInput.value ? '' : matches ? `${active} of ${matches}` : 'No results';
});

historySearch.addEventListener('input', () => refreshLibrary('history'));
bookmarksSearch.addEventListener('input', () => refreshLibrary('bookmarks'));
notesSearch.addEventListener('input', () => refreshLibrary('notes'));
document.querySelector('#clear-history').addEventListener('click', async () => {
  if (await window.artemis.clearHistory()) refreshLibrary('history');
});
document.querySelector('#open-downloads-folder').addEventListener('click', () => window.artemis.openDownloadsFolder());
document.querySelector('#clear-downloads').addEventListener('click', () => window.artemis.clearDownloads());

// Background tabs can update history at any moment; hold list re-renders until a
// press finishes so the row under the pointer isn't replaced mid-click.
let pointerHeld = false;
const deferredRefreshes = new Set();
controlPage.addEventListener('pointerdown', () => {
  pointerHeld = true;
});
window.addEventListener('pointerup', () => {
  pointerHeld = false;
  setTimeout(() => {
    for (const kind of deferredRefreshes) refreshLibrary(kind);
    deferredRefreshes.clear();
  });
});

function refreshLibrary(kind) {
  if (kind !== currentSection) return;
  if (pointerHeld && kind !== 'downloads') {
    deferredRefreshes.add(kind);
    return;
  }
  if (kind === 'history') window.artemis.listHistory(historySearch.value).then(renderHistory);
  if (kind === 'downloads') window.artemis.listDownloads().then(renderDownloads);
  if (kind === 'bookmarks') window.artemis.listBookmarks(bookmarksSearch.value).then(renderBookmarks);
  if (kind === 'notes') window.artemis.listNotes(notesSearch.value).then(renderNotes);
}

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function emptyState(message) {
  return element('div', 'library-empty', message);
}

function siteRow(entry, { meta, onRemove, removeLabel, extra = [], preferNewTab = false }) {
  const row = element('div', 'library-row');
  const open = element('button', 'library-open');
  open.type = 'button';
  open.title = entry.url;
  const monogram = element('span', 'library-monogram', (hostOf(entry.url)[0] || '•').toUpperCase());
  const copy = element('span', 'library-copy');
  copy.append(element('span', 'library-title', entry.title || entry.url), element('span', 'library-meta', meta));
  open.append(monogram, copy);
  open.addEventListener('click', (event) => window.artemis.openURL(entry.url, { newTab: event.metaKey || preferNewTab }));
  const remove = element('button', 'library-remove', '×');
  remove.type = 'button';
  remove.setAttribute('aria-label', removeLabel);
  remove.title = removeLabel;
  remove.addEventListener('click', onRemove);
  row.append(open, ...extra, remove);
  return row;
}

const dayFormat = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const timeFormat = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

function dayLabel(timestamp) {
  const day = new Date(timestamp);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (day.toDateString() === today.toDateString()) return `Today — ${dayFormat.format(day)}`;
  if (day.toDateString() === yesterday.toDateString()) return `Yesterday — ${dayFormat.format(day)}`;
  return dayFormat.format(day);
}

function renderHistory(entries) {
  if (!entries.length) {
    historyList.replaceChildren(emptyState(historySearch.value ? 'No pages match your search.' : 'Pages you visit will appear here.'));
    return;
  }
  const nodes = [];
  let currentDay = '';
  for (const entry of entries) {
    const label = dayLabel(entry.visitedAt);
    if (label !== currentDay) {
      currentDay = label;
      nodes.push(element('h2', 'library-day', label));
    }
    const time = element('span', 'library-time', timeFormat.format(entry.visitedAt));
    const row = siteRow(entry, {
      meta: hostOf(entry.url),
      removeLabel: `Remove ${entry.title} from history`,
      onRemove: () => window.artemis.removeHistoryEntry(entry.id)
    });
    row.prepend(time);
    nodes.push(row);
  }
  historyList.replaceChildren(...nodes);
}

const noteKindLabels = { selection: 'Selection', link: 'Link', image: 'Image', video: 'Video', page: 'Page' };

function renderNotes(notes) {
  if (!notes.length) {
    notesList.replaceChildren(emptyState(notesSearch.value ? 'No notes match your search.' : 'Right-click a page, link, or selection and choose Add to Note.'));
    return;
  }
  notesList.replaceChildren(...notes.map((note) => {
    const openURL = note.kind === 'link' || note.kind === 'image' || note.kind === 'video' ? note.url : (note.pageURL || note.url);
    const where = note.pageTitle || hostOf(note.pageURL || note.url);
    return siteRow({ url: openURL, title: note.text }, {
      meta: `${noteKindLabels[note.kind] || 'Note'}${where ? ` · ${where}` : ''} · ${timeFormat.format(note.createdAt)}`,
      removeLabel: 'Delete note',
      onRemove: () => window.artemis.removeNote(note.id)
    });
  }));
}

function renderBookmarks(bookmarks) {
  if (!bookmarks.length) {
    bookmarksList.replaceChildren(emptyState(bookmarksSearch.value ? 'No bookmarks match your search.' : 'Click the star in the address bar or press ⌘D to bookmark a page.'));
    return;
  }
  bookmarksList.replaceChildren(...bookmarks.map((bookmark) => {
    const rename = element('button', 'library-action', 'Rename');
    rename.type = 'button';
    const row = siteRow(bookmark, {
      meta: bookmark.url,
      removeLabel: `Delete bookmark ${bookmark.title}`,
      onRemove: () => window.artemis.removeBookmark(bookmark.id),
      extra: [rename],
      preferNewTab: layoutPreferences.openBookmarksInNewTab
    });
    rename.addEventListener('click', () => startRename(row, bookmark));
    return row;
  }));
}

function startRename(row, bookmark) {
  const title = row.querySelector('.library-title');
  const input = element('input', 'library-rename');
  input.value = bookmark.title;
  input.setAttribute('aria-label', 'Bookmark name');
  let finished = false;
  const finish = async (save) => {
    if (finished) return;
    finished = true;
    if (save && input.value.trim() && input.value.trim() !== bookmark.title) await window.artemis.renameBookmark(bookmark.id, input.value);
    else refreshLibrary('bookmarks');
  };
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') finish(true);
    if (event.key === 'Escape') finish(false);
  });
  input.addEventListener('blur', () => finish(true));
  input.addEventListener('click', (event) => event.stopPropagation());
  row.querySelector('.library-open').replaceWith(input);
  input.focus();
  input.select();
  title.remove();
}

function formatBytes(bytes) {
  if (!bytes) return '0 KB';
  const units = ['bytes', 'KB', 'MB', 'GB'];
  const index = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / 1024 ** index;
  return `${value >= 100 || index === 0 ? Math.round(value) : value.toFixed(1)} ${units[index]}`;
}

function downloadStatus(record) {
  if (record.state === 'progressing') {
    const total = record.totalBytes ? ` of ${formatBytes(record.totalBytes)}` : '';
    if (record.paused) return `Paused — ${formatBytes(record.receivedBytes)}${total}`;
    const speed = record.bytesPerSecond ? ` — ${formatBytes(record.bytesPerSecond)}/s` : '';
    return `${formatBytes(record.receivedBytes)}${total}${speed}`;
  }
  if (record.state === 'completed') return record.exists ? `${formatBytes(record.totalBytes || record.receivedBytes)} — ${hostOf(record.url)}` : 'Deleted';
  if (record.state === 'cancelled') return 'Cancelled';
  return 'Failed — the download was interrupted';
}

const downloadRows = new Map();

// Rows are updated in place: progress events arrive several times a second, and
// replacing a button between pointerdown and click would swallow the click.
function renderDownloads(records) {
  if (!records.length) {
    downloadRows.clear();
    downloadsList.replaceChildren(emptyState('Files you download will appear here.'));
    return;
  }
  const seen = new Set();
  const rows = records.map((record) => {
    seen.add(record.id);
    const row = downloadRows.get(record.id) || createDownloadRow(record);
    downloadRows.set(record.id, row);
    updateDownloadRow(row, record);
    return row;
  });
  for (const id of downloadRows.keys()) if (!seen.has(id)) downloadRows.delete(id);
  const current = [...downloadsList.children];
  if (current.length !== rows.length || rows.some((row, index) => current[index] !== row)) downloadsList.replaceChildren(...rows);
}

function createDownloadRow(record) {
  const row = element('div', 'library-row download-row');
  const extension = (record.filename.split('.').pop() || '').slice(0, 4).toUpperCase();
  const icon = element('span', 'download-icon', record.filename.includes('.') ? extension : 'FILE');
  const copy = element('span', 'library-copy');
  const progress = element('span', 'download-progress');
  copy.append(element('span', 'library-title', record.filename), element('span', 'library-meta'), progress);
  const actions = element('span', 'download-actions');
  const remove = element('button', 'library-remove', '×');
  remove.type = 'button';
  remove.setAttribute('aria-label', `Remove ${record.filename} from the list`);
  remove.title = 'Remove from list';
  remove.addEventListener('click', () => window.artemis.downloadAction(record.id, 'remove'));
  row.append(icon, copy, actions, remove);
  return row;
}

function updateDownloadRow(row, record) {
  row.className = `library-row download-row ${record.state}`;
  row.querySelector('.library-meta').textContent = downloadStatus(record);
  const progress = row.querySelector('.download-progress');
  progress.hidden = record.state !== 'progressing';
  progress.classList.toggle('indeterminate', !record.totalBytes);
  progress.style.setProperty('--progress', `${record.totalBytes ? Math.round((record.receivedBytes / record.totalBytes) * 100) : 0}%`);

  const wanted = record.state === 'progressing'
    ? [[record.paused ? 'Resume' : 'Pause', record.paused ? 'resume' : 'pause'], ['Cancel', 'cancel']]
    : record.state === 'completed'
      ? (record.exists ? [['Open', 'open'], ['Show in Finder', 'show']] : [])
      : [['Retry', 'retry']];
  const actions = row.querySelector('.download-actions');
  const key = wanted.map(([, name]) => name).join(',');
  if (actions.dataset.key === key) return;
  actions.dataset.key = key;
  actions.replaceChildren(...wanted.map(([label, name]) => {
    const button = element('button', 'library-action', label);
    button.type = 'button';
    button.addEventListener('click', () => window.artemis.downloadAction(record.id, name));
    return button;
  }));
}

function applyDownloadSummary(summary) {
  downloadsButton.hidden = !summary.count;
  downloadsButton.classList.toggle('active', summary.active > 0);
  downloadsButton.style.setProperty('--progress', `${Math.round(Math.max(summary.progress, 0) * 100)}%`);
}

let latestAppearance = null;

function resolvedTabLayout(stored) {
  if (stored === 'vertical' || stored === 'horizontal') return stored;
  return window.innerHeight > window.innerWidth * 0.92 ? 'vertical' : 'horizontal';
}

function placeAddressBar() {
  const toolbar = document.querySelector('.toolbar');
  const chrome = document.querySelector('.browser-chrome');
  if (!toolbar || !chrome) return;
  if (document.documentElement.dataset.addressBar === 'bottom') {
    if (toolbar.parentElement !== document.body) document.body.append(toolbar);
  } else if (toolbar.parentElement !== chrome) {
    chrome.append(toolbar);
  }
}

const TOOLBAR_BUTTON_ORDER = ['copy', 'paste', 'screenshot', 'save', 'home'];
let tabsRevealed = false;
let tabsRevealMode = 'hover';
let revealIntentTimer;
let sentSidebarState = '';
let loadBarTimer;
let shownLoadStyle = null;

function currentLoadStyle() {
  return ['buffer', 'pill', 'address', 'tab'].includes(latestAppearance?.loadStyle) ? latestAppearance.loadStyle : 'buffer';
}

function syncLoadBar(loading) {
  const style = currentLoadStyle();
  const styleChanged = shownLoadStyle !== style;
  shownLoadStyle = style;
  document.documentElement.dataset.loadStyle = style;
  if (style === 'tab') {
    addressForm.classList.remove('load-active', 'load-done');
    loadBar.classList.remove('active', 'done');
    loadBar.hidden = true;
    return;
  }
  if (style === 'buffer') {
    addressForm.classList.remove('load-active', 'load-done');
    if (loading) {
      clearTimeout(loadBarTimer);
      loadBar.hidden = false;
      loadBar.classList.remove('done');
      if (!loadBar.classList.contains('active') || styleChanged) {
        loadBar.classList.remove('active');
        requestAnimationFrame(() => loadBar.classList.add('active'));
      }
      return;
    }
    if (!loadBar.classList.contains('active') && !loadBar.classList.contains('done')) return;
    loadBar.classList.remove('active');
    loadBar.classList.add('done');
    clearTimeout(loadBarTimer);
    loadBarTimer = setTimeout(() => {
      loadBar.classList.remove('done');
      loadBar.hidden = true;
    }, 560);
    return;
  }
  loadBar.classList.remove('active', 'done');
  loadBar.hidden = true;
  if (loading) {
    clearTimeout(loadBarTimer);
    addressForm.classList.remove('load-done');
    if (!addressForm.classList.contains('load-active') || styleChanged) {
      addressForm.classList.remove('load-active');
      requestAnimationFrame(() => addressForm.classList.add('load-active'));
    }
    return;
  }
  if (!addressForm.classList.contains('load-active') && !addressForm.classList.contains('load-done')) return;
  addressForm.classList.remove('load-active');
  addressForm.classList.add('load-done');
  clearTimeout(loadBarTimer);
  loadBarTimer = setTimeout(() => addressForm.classList.remove('load-done'), 560);
}

function syncVerticalTabs() {
  const root = document.documentElement;
  const vertical = root.dataset.tabLayout === 'vertical';
  const auto = vertical && latestAppearance?.autoHideVerticalTabs === true;
  if (!auto) tabsRevealed = false;
  const revealed = auto && tabsRevealed;
  root.dataset.autoHideTabs = auto ? 'on' : 'off';
  root.dataset.tabsRevealed = revealed ? 'on' : 'off';
  tabsToggle.hidden = !auto;
  tabsToggle.setAttribute('aria-expanded', String(revealed));
  tabsToggle.setAttribute('aria-label', revealed ? 'Hide tabs' : 'Show tabs');
  tabsToggle.title = revealed ? 'Hide tabs' : 'Show tabs';
  tabEdge.hidden = !auto;
  // The main process slides the page; tell it only when something actually changed.
  const next = `${revealed}:${tabsRevealMode}`;
  if (next === sentSidebarState) return;
  sentSidebarState = next;
  window.artemis.setSidebarRevealed(revealed, tabsRevealMode);
}

function revealVerticalTabs(mode = 'hover') {
  clearTimeout(revealIntentTimer);
  if (document.documentElement.dataset.autoHideTabs !== 'on') return;
  // Hovering never turns a sidebar opened with the button back into a hover one.
  if (tabsRevealed && (mode === 'hover' || tabsRevealMode === mode)) return;
  tabsRevealed = true;
  tabsRevealMode = mode;
  syncVerticalTabs();
}

function concealVerticalTabs() {
  clearTimeout(revealIntentTimer);
  if (document.documentElement.dataset.autoHideTabs !== 'on' || !tabsRevealed) return;
  tabsRevealed = false;
  tabsRevealMode = 'hover';
  syncVerticalTabs();
}

async function flashToolbarAction(button, task) {
  const title = button.title;
  let result;
  try {
    result = await task();
  } catch (error) {
    result = { ok: false, error: error.message };
  }
  if (result?.canceled) return;
  button.classList.remove('confirmed');
  if (result?.ok === false) button.title = result.error || 'Couldn’t do that';
  else if (result?.kind === 'selection') button.title = 'Copied';
  else if (result?.kind === 'url') button.title = 'Copied address';
  else button.title = button.dataset.doneTitle || 'Done';
  void button.offsetWidth;
  button.classList.add('confirmed');
  setTimeout(() => {
    button.classList.remove('confirmed');
    button.title = title;
  }, 1100);
}

function applyChromeMetrics(resolved, addressBottom) {
  const root = document.documentElement;
  if (addressBottom && resolved === 'vertical') {
    root.style.setProperty('--toolbar-bottom', '0px');
    root.style.setProperty('--address-toolbar-height', '52px');
  } else if (addressBottom) {
    root.style.setProperty('--toolbar-bottom', '45px');
    root.style.setProperty('--address-toolbar-height', '61px');
  } else if (resolved === 'vertical') {
    root.style.setProperty('--toolbar-bottom', '52px');
    root.style.removeProperty('--address-toolbar-height');
  } else {
    root.style.setProperty('--toolbar-bottom', '106px');
    root.style.removeProperty('--address-toolbar-height');
  }
}

function applyLayoutPreferences(appearance) {
  latestAppearance = appearance;
  const stored = ['horizontal', 'vertical', 'automatic'].includes(appearance.tabLayout) ? appearance.tabLayout : 'horizontal';
  const resolved = resolvedTabLayout(stored);
  const addressBottom = appearance.addressBar === 'bottom';
  layoutPreferences = {
    tabLayout: stored,
    showBookmarksBar: appearance.showBookmarksBar === true,
    openBookmarksInNewTab: appearance.openBookmarksInNewTab === true
  };
  document.documentElement.dataset.tabLayout = resolved;
  document.documentElement.dataset.addressBar = addressBottom ? 'bottom' : 'top';
  applyChromeMetrics(resolved, addressBottom);
  placeAddressBar();
  document.documentElement.dataset.bookmarksBar = layoutPreferences.showBookmarksBar ? 'shown' : 'hidden';
  bookmarksBar.hidden = !layoutPreferences.showBookmarksBar;
  tabLayoutChoices.forEach((choice) => {
    choice.checked = choice.value === stored;
  });
  document.documentElement.dataset.reduceMotion = appearance.reduceMotion ? 'on' : 'off';
  ArtemisThemes.applyFont(document.documentElement, appearance.fontFamily);
  const toolbarButtons = Array.isArray(appearance.toolbarButtons)
    ? appearance.toolbarButtons
    : (appearance.showHomeButton === false ? [] : ['home']);
  document.querySelectorAll('[data-toolbar-button]').forEach((node) => {
    const selected = toolbarButtons.includes(node.dataset.toolbarButton);
    if (node.classList.contains('palette-choice')) node.setAttribute('aria-pressed', String(selected));
    else node.hidden = !selected;
  });
  syncVerticalTabs();
  document.documentElement.dataset.loadStyle = currentLoadStyle();
  const activityBody = document.querySelector('#activity-body');
  if (activityBody) activityBody.hidden = appearance.activityDashboard === false;
  if (currentSection === 'activity' && appearance.activityDashboard !== false) loadActivity();
  syncLoadBar(addressForm.classList.contains('loading'));
  preferenceControls.forEach((control) => {
    const value = appearance[control.dataset.preference];
    if (control.type === 'checkbox') control.checked = value === true;
    else control.querySelectorAll('input[type="radio"]').forEach((radio) => { radio.checked = radio.value === value; });
  });
  document.querySelector('[data-preference="clock24Hour"]').disabled = appearance.showClock === false;
  showBookmarksBar.checked = layoutPreferences.showBookmarksBar;
  openBookmarksInNewTab.checked = layoutPreferences.openBookmarksInNewTab;
  refreshBookmarkViews();
}

async function refreshBookmarkViews() {
  const bookmarks = await window.artemis.listBookmarks('');
  bookmarkCount.textContent = bookmarks.length
    ? `You have ${bookmarks.length} ${bookmarks.length === 1 ? 'bookmark' : 'bookmarks'}.`
    : 'No bookmarks yet.';
  if (!layoutPreferences.showBookmarksBar) return;
  if (!bookmarks.length) {
    bookmarksBarItems.replaceChildren(element('span', 'bookmarks-bar-hint', 'For quick access, bookmark pages with the star in the address bar.'));
    return;
  }
  bookmarksBarItems.replaceChildren(...bookmarks.map((bookmark) => {
    const chip = element('button', 'bookmark-chip');
    chip.type = 'button';
    chip.title = `${bookmark.title}\n${bookmark.url}`;
    chip.append(element('span', 'bookmark-chip-mark', (hostOf(bookmark.url)[0] || '•').toUpperCase()), element('span', 'bookmark-chip-title', bookmark.title));
    chip.addEventListener('click', (event) => {
      window.artemis.openURL(bookmark.url, { newTab: event.metaKey || layoutPreferences.openBookmarksInNewTab });
    });
    chip.addEventListener('auxclick', (event) => {
      if (event.button === 1) window.artemis.openURL(bookmark.url, { newTab: true });
    });
    return chip;
  }));
}

// Settings › Fonts. Each choice previews itself in its own face; picking one saves the
// fontFamily preference, which also restyles open websites.
function renderFontChoices() {
  const list = document.querySelector('#font-choices');
  if (!list) return;
  list.replaceChildren(...ArtemisThemes.FONTS.map((font) => {
    const choice = element('label', 'font-choice');
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = 'font-family';
    input.value = font.id;
    input.checked = font.id === (latestAppearance?.fontFamily || ArtemisThemes.DEFAULT_FONT);
    const card = element('span', 'font-choice-card');
    const heading = element('span', 'font-choice-name', font.name);
    if (font.id === ArtemisThemes.DEFAULT_FONT) heading.append(element('span', 'font-choice-badge', 'Default'));
    const sample = element('span', 'font-choice-sample', 'The quick brown fox jumps over the lazy dog');
    sample.style.fontFamily = font.stack;
    card.append(heading, sample, element('span', 'font-choice-detail', font.detail));
    choice.append(input, card);
    return choice;
  }));
}
renderFontChoices();

preferenceControls.forEach((control) => {
  control.addEventListener('change', async (event) => {
    const value = control.type === 'checkbox' ? control.checked : event.target.value;
    applyLayoutPreferences(await window.artemis.setPreference(control.dataset.preference, value));
  });
});

document.querySelectorAll('.palette-choice').forEach((choice) => {
  choice.addEventListener('click', async () => {
    const current = new Set(Array.isArray(latestAppearance?.toolbarButtons) ? latestAppearance.toolbarButtons : ['home']);
    if (current.has(choice.dataset.toolbarButton)) current.delete(choice.dataset.toolbarButton);
    else current.add(choice.dataset.toolbarButton);
    applyLayoutPreferences(await window.artemis.setPreference('toolbarButtons', TOOLBAR_BUTTON_ORDER.filter((id) => current.has(id))));
  });
});

tabLayoutChoices.forEach((choice) => {
  choice.addEventListener('change', async () => {
    if (choice.checked) applyLayoutPreferences(await window.artemis.setPreference('tabLayout', choice.value));
  });
});
window.addEventListener('resize', () => {
  if (latestAppearance?.tabLayout !== 'automatic') return;
  const resolved = resolvedTabLayout('automatic');
  if (document.documentElement.dataset.tabLayout !== resolved) applyLayoutPreferences(latestAppearance);
});
showBookmarksBar.addEventListener('change', async () => {
  applyLayoutPreferences(await window.artemis.setPreference('showBookmarksBar', showBookmarksBar.checked));
});
openBookmarksInNewTab.addEventListener('change', async () => {
  applyLayoutPreferences(await window.artemis.setPreference('openBookmarksInNewTab', openBookmarksInNewTab.checked));
});
document.querySelector('#all-bookmarks').addEventListener('click', () => window.artemis.openControlPage('bookmarks'));
document.querySelector('#manage-bookmarks').addEventListener('click', () => selectControlSection('bookmarks'));
document.querySelector('#delete-all-bookmarks').addEventListener('click', () => window.artemis.clearBookmarks());
document.querySelector('#import-bookmarks').addEventListener('click', async () => {
  const result = await window.artemis.importBookmarks();
  if (result.canceled) return;
  bookmarkTransferFeedback.textContent = result.error
    ? `Couldn’t import that file: ${result.error}`
    : result.added ? `Imported ${result.added} ${result.added === 1 ? 'bookmark' : 'bookmarks'}.` : 'No new bookmarks were found in that file.';
});
document.querySelector('#export-bookmarks').addEventListener('click', async () => {
  const result = await window.artemis.exportBookmarks();
  if (result.canceled) return;
  bookmarkTransferFeedback.textContent = result.error
    ? `Couldn’t export bookmarks: ${result.error}`
    : `Exported ${result.exported} ${result.exported === 1 ? 'bookmark' : 'bookmarks'}.`;
});

const updatePanel = document.querySelector('#update-panel');
const updatePrimary = document.querySelector('#update-primary');
const updateSecondary = document.querySelector('#update-secondary');
const reportProblem = document.querySelector('#report-problem');
let updateState = { status: 'unconfigured' };

function relativeTime(iso) {
  const time = Date.parse(iso || '');
  if (!time) return '';
  const minutes = Math.round((Date.now() - time) / 60000);
  if (minutes < 1) return 'just now';
  const format = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
  if (minutes < 60) return format.format(-minutes, 'minute');
  if (minutes < 1440) return format.format(-Math.round(minutes / 60), 'hour');
  return format.format(-Math.round(minutes / 1440), 'day');
}

const pauseUpdates = document.querySelector('#pause-updates');
const pauseUpdatesDetail = document.querySelector('#pause-updates-detail');

function renderUpdates(updates) {
  updateState = updates || { status: 'unconfigured' };
  const { status, currentVersion, latestVersion, checkedAt, error, note, publishedAt, downloadURL, progress } = updateState;
  const pausedUntil = Date.parse(updateState.pausedUntil || '');
  const paused = pausedUntil > Date.now();
  appMenu.classList.toggle('has-update', status === 'available' && !paused);
  appMenu.title = status === 'available' && !paused ? `Artemis ${latestVersion} is available` : 'Customize and control Artemis Browser';
  pauseUpdates.value = String(updateState.pauseDays || 0);
  if (paused) {
    const date = new Date(pausedUntil).toLocaleDateString(undefined, { dateStyle: 'long' });
    pauseUpdatesDetail.textContent = status === 'available'
      ? `Automatic checks resume on ${date}. Artemis ${latestVersion} is ready, and the dot on ⋮ comes back then.`
      : `Automatic checks resume on ${date}. You can still check yourself from this page.`;
  } else {
    pauseUpdatesDetail.textContent = 'Skip automatic checks and the update dot for up to 2 months. You can still check yourself from this page.';
  }
  reportProblem.hidden = !updateState.issuesURL;
  if (aboutInfo) renderAboutDetails(updateState);
  updatePanel.dataset.status = status;
  const checked = checkedAt ? `Last checked ${relativeTime(checkedAt)}.` : '';
  const copy = {
    unconfigured: ['Updates aren’t set up for this build', 'Builds published by the GitHub release workflow know where to look for new versions.', null],
    idle: ['Check for updates', checked || `You’re on version ${currentVersion}.`, 'Check for Updates'],
    checking: ['Checking for updates…', 'Looking for the latest release on GitHub.', 'Checking…'],
    current: ['Artemis is up to date', `${note || `Version ${currentVersion} is the latest.`} ${checked}`.trim(), 'Check Again'],
    available: [`Artemis ${latestVersion} is available`, error || `You have ${currentVersion}.${publishedAt ? ` Released ${new Date(publishedAt).toLocaleDateString(undefined, { dateStyle: 'medium' })}.` : ''}`, downloadURL ? 'Update' : 'View Release'],
    downloading: [`Downloading Artemis ${latestVersion}…`, progress == null ? 'Downloading the update.' : `Downloaded ${Math.round(progress * 100)}%.`, null],
    installing: [`Installing Artemis ${latestVersion}…`, 'Artemis will restart when the new version is in place.', null],
    error: ['Couldn’t check for updates', error || 'Check your connection and try again.', 'Try Again']
  }[status] || ['Check for updates', '', 'Check for Updates'];
  document.querySelector('#update-title').textContent = copy[0];
  document.querySelector('#update-detail').textContent = copy[1];
  updatePrimary.hidden = !copy[2];
  updatePrimary.textContent = copy[2] || '';
  updatePrimary.disabled = status === 'checking' || status === 'downloading' || status === 'installing';
  updateSecondary.hidden = !['available', 'downloading', 'current'].includes(status) || !updateState.releasesURL;
  updateSecondary.textContent = status === 'current' ? 'All releases' : 'Release notes';
}

pauseUpdates.addEventListener('change', async () => {
  renderUpdates(await window.artemis.pauseUpdates(Number(pauseUpdates.value)));
});
updatePrimary.addEventListener('click', async () => {
  if (updateState.status === 'available') renderUpdates(await window.artemis.downloadUpdate());
  else renderUpdates(await window.artemis.checkForUpdates());
});
updateSecondary.addEventListener('click', () => window.artemis.openUpdateLink('release'));
reportProblem.addEventListener('click', () => window.artemis.openUpdateLink('issues'));
document.querySelector('#about-privacy').addEventListener('click', () => selectControlSection('privacy'));
document.querySelector('#about-help').addEventListener('click', () => window.artemis.openUpdateLink('help'));
document.querySelector('#about-notes').addEventListener('click', () => window.artemis.openUpdateLink('release'));
document.querySelector('#about-profile-open').addEventListener('click', () => window.artemis.showProfileFolder());
document.querySelector('#about-show-more').addEventListener('click', (event) => {
  const open = event.currentTarget.textContent === 'Show more';
  for (const row of document.querySelectorAll('.about-more')) row.hidden = !open;
  event.currentTarget.textContent = open ? 'Show less' : 'Show more';
});
for (const button of document.querySelectorAll('.about-copy')) {
  button.addEventListener('click', async () => {
    const panel = button.closest('.about-panel');
    const text = [...panel.querySelectorAll('dt')].map((label) => {
      const value = [...label.parentElement.querySelector('dd').childNodes]
        .filter((node) => node.nodeType === Node.TEXT_NODE || (node.nodeType === Node.ELEMENT_NODE && node.tagName !== 'BUTTON'))
        .map((node) => node.textContent)
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      return `${label.textContent}: ${value}`;
    }).join('\n');
    const copied = await window.artemis.copyText(text);
    button.textContent = copied ? 'Copied' : 'Copy';
    setTimeout(() => { button.textContent = 'Copy'; }, 1400);
  });
}
window.artemis.onUpdatesChanged(renderUpdates);
window.artemis.getUpdates().then(renderUpdates);

// Window kind, profile and timed sessions.
const sessionTimer = document.querySelector('#session-timer');
const sessionTimerTime = document.querySelector('#session-timer-time');
const privateBadge = document.querySelector('#private-badge');
const profileButton = document.querySelector('#profile-button');
let windowInfo = { kind: 'normal', profile: { name: 'Personal', color: 'blue' }, timer: null };
let timerInterval = null;

function formatRemaining(milliseconds) {
  const total = Math.max(0, Math.ceil(milliseconds / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = String(total % 60).padStart(2, '0');
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}` : `${minutes}:${seconds}`;
}

function tickTimer() {
  if (!windowInfo.timer) return;
  const remaining = windowInfo.timer.endsAt - Date.now();
  sessionTimerTime.textContent = formatRemaining(remaining);
  sessionTimer.classList.toggle('ending', remaining <= 60000);
  sessionTimer.setAttribute('aria-label', `Session ends in ${formatRemaining(remaining)}`);
}

function applyWindowInfo(info) {
  if (!info) return;
  windowInfo = info;
  const { kind, profile } = info;
  document.documentElement.dataset.windowKind = kind;
  privateBadge.hidden = kind === 'normal';
  document.querySelector('#private-badge-label').textContent = kind === 'timed' ? 'Timed' : 'Private';
  profileButton.hidden = kind !== 'normal';
  profileButton.dataset.color = profile.color;
  document.querySelector('#profile-initial').textContent = (profile.name.trim()[0] || 'P').toUpperCase();
  profileButton.title = `${profile.name} profile`;
  sessionTimer.hidden = !info.timer;
  clearInterval(timerInterval);
  if (info.timer) {
    tickTimer();
    timerInterval = setInterval(tickTimer, 1000);
  }
  refreshBookmarkViews();
}

profileButton.addEventListener('click', () => window.artemis.showProfileMenu());
privateBadge.addEventListener('click', () => window.artemis.showProfileMenu());
document.querySelector('#session-timer-extend').addEventListener('click', () => window.artemis.extendTimer(10));
document.querySelector('#session-timer-stop').addEventListener('click', () => window.artemis.stopTimer());
window.artemis.onWindowInfo(applyWindowInfo);
window.artemis.getWindowInfo().then(applyWindowInfo);

// Profiles settings.
const profileList = document.querySelector('#profile-list');
const newProfileForm = document.querySelector('#new-profile-form');
const newProfileName = document.querySelector('#new-profile-name');
const newProfileColors = document.querySelector('#new-profile-colors');
const profileFeedback = document.querySelector('#profile-feedback');
let newProfileColor = 'purple';

function colorPicker(container, selected, onPick, colors) {
  container.replaceChildren(...colors.map((color) => {
    const swatch = element('button', 'profile-swatch');
    swatch.type = 'button';
    swatch.dataset.color = color;
    swatch.setAttribute('role', 'radio');
    swatch.setAttribute('aria-checked', String(color === selected));
    swatch.setAttribute('aria-label', color);
    swatch.title = color[0].toUpperCase() + color.slice(1);
    swatch.addEventListener('click', () => onPick(color));
    return swatch;
  }));
}

async function refreshProfiles() {
  const { profiles, currentId, colors } = await window.artemis.listProfiles();
  colorPicker(newProfileColors, newProfileColor, (color) => {
    newProfileColor = color;
    refreshProfiles();
  }, colors);
  profileList.replaceChildren(...profiles.map((profile) => {
    const card = element('div', 'settings-card profile-card');
    const avatar = element('span', 'profile-avatar', (profile.name[0] || 'P').toUpperCase());
    avatar.dataset.color = profile.color;
    const copy = element('div', 'profile-copy');
    const name = element('h2', '', profile.name);
    const tags = [profile.id === currentId ? 'This window' : '', profile.open && profile.id !== currentId ? 'Open' : '', profile.id === 'default' ? 'Default' : ''].filter(Boolean);
    copy.append(name, element('p', '', tags.join(' · ') || 'Not open'));
    const actions = element('div', 'settings-buttons');
    const open = element('button', 'secondary-button', profile.id === currentId ? 'Open New Window' : 'Open');
    open.type = 'button';
    open.addEventListener('click', () => window.artemis.openProfile(profile.id));
    const rename = element('button', 'secondary-button', 'Edit');
    rename.type = 'button';
    rename.addEventListener('click', () => editProfile(card, profile, colors));
    actions.append(open, rename);
    if (profile.id !== 'default') {
      const remove = element('button', 'secondary-button danger-button', 'Delete');
      remove.type = 'button';
      remove.addEventListener('click', async () => {
        if (await window.artemis.deleteProfile(profile.id)) refreshProfiles();
      });
      actions.append(remove);
    }
    card.append(avatar, copy, actions);
    return card;
  }));
}

function editProfile(card, profile, colors) {
  let color = profile.color;
  const form = element('form', 'profile-edit');
  const input = element('input', 'text-input');
  input.value = profile.name;
  input.maxLength = 40;
  input.setAttribute('aria-label', 'Profile name');
  const picker = element('div', 'profile-color-picker');
  const paint = () => colorPicker(picker, color, (next) => { color = next; paint(); }, colors);
  paint();
  const save = element('button', 'secondary-button', 'Save');
  save.type = 'submit';
  const cancel = element('button', 'secondary-button', 'Cancel');
  cancel.type = 'button';
  cancel.addEventListener('click', refreshProfiles);
  form.append(input, picker, cancel, save);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const result = await window.artemis.updateProfile(profile.id, { name: input.value, color });
    if (result.error) profileFeedback.textContent = result.error;
    refreshProfiles();
  });
  card.querySelector('.profile-copy').replaceChildren(form);
  card.querySelector('.settings-buttons').remove();
  input.focus();
  input.select();
}

newProfileForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const result = await window.artemis.createProfile({ name: newProfileName.value, color: newProfileColor });
  profileFeedback.textContent = result.error || `Opened a window for “${result.profile.name}”.`;
  if (!result.error) newProfileName.value = '';
  refreshProfiles();
});
document.querySelector('#open-private-window').addEventListener('click', () => window.artemis.newPrivateWindow());
document.querySelector('#start-timed-session').addEventListener('click', () => {
  window.artemis.newPrivateWindow(Number(document.querySelector('#timed-session-length').value));
});

// Browser lock.
const lockScreen = document.querySelector('#lock-screen');
const lockForm = document.querySelector('#lock-form');
const lockPasscode = document.querySelector('#lock-passcode');
const lockError = document.querySelector('#lock-error');
const passcodeForm = document.querySelector('#passcode-form');
const passcodeCurrent = document.querySelector('#passcode-current');
const passcodeNew = document.querySelector('#passcode-new');
const passcodeConfirm = document.querySelector('#passcode-confirm');
const passcodeFeedback = document.querySelector('#passcode-feedback');
let lockState = { enabled: false, locked: false };
let lockRetryTimer = null;

function applyLock(lock) {
  lockState = lock;
  const wasLocked = !lockScreen.hidden;
  lockScreen.hidden = !lock.locked;
  document.documentElement.dataset.locked = lock.locked ? 'true' : 'false';
  if (lock.locked) {
    document.title = 'Artemis Browser — Locked';
    if (!wasLocked) {
      lockPasscode.value = '';
      lockError.textContent = '';
    }
    setTimeout(() => lockPasscode.focus(), 50);
  } else {
    render(state);
    if (wasLocked) refreshBookmarkViews();
  }
  showRetryCountdown(lock.blockedUntil);
  if (currentSection === 'lock') renderLockSettings(lock);
}

function showRetryCountdown(blockedUntil) {
  clearInterval(lockRetryTimer);
  const update = () => {
    const seconds = Math.ceil((blockedUntil - Date.now()) / 1000);
    lockPasscode.disabled = seconds > 0;
    if (seconds > 0) lockError.textContent = `Too many attempts. Try again in ${seconds}s.`;
    else {
      clearInterval(lockRetryTimer);
      if (lockError.textContent.startsWith('Too many')) lockError.textContent = '';
      if (!lockScreen.hidden) lockPasscode.focus();
    }
  };
  if (blockedUntil) {
    update();
    lockRetryTimer = setInterval(update, 1000);
  } else {
    lockPasscode.disabled = false;
  }
}

lockForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!lockPasscode.value) return;
  const result = await window.artemis.unlock(lockPasscode.value);
  lockPasscode.value = '';
  if (result.error) {
    lockError.textContent = result.error;
    lockForm.classList.remove('shake');
    void lockForm.offsetWidth;
    lockForm.classList.add('shake');
    showRetryCountdown(result.lock.blockedUntil);
  }
});
document.querySelector('#forgot-passcode').addEventListener('click', () => window.artemis.resetLock());

function renderLockSettings(lock) {
  lockState = lock;
  document.querySelector('#lock-status-title').textContent = lock.enabled ? 'Browser lock is on' : 'Browser lock is off';
  document.querySelector('#lock-status-detail').textContent = lock.enabled
    ? 'Artemis asks for your passcode after you lock it. Locking covers every window, including private ones.'
    : 'Set a passcode to lock Artemis when you step away. Locking covers every window, including private ones.';
  document.querySelector('.lock-status-card').classList.toggle('on', lock.enabled);
  document.querySelector('#lock-now').hidden = !lock.enabled;
  document.querySelector('#passcode-form-title').textContent = lock.enabled ? 'Change passcode' : 'Set a passcode';
  document.querySelector('#passcode-form-detail').textContent = lock.enabled
    ? 'Enter your current passcode to change it or turn the lock off.'
    : 'Use 4 to 32 characters. You’ll need it every time you unlock Artemis.';
  passcodeCurrent.hidden = !lock.enabled;
  document.querySelector('#remove-passcode').hidden = !lock.enabled;
  document.querySelector('#save-passcode').textContent = lock.enabled ? 'Change Passcode' : 'Turn On Lock';
  document.querySelector('.lock-options').classList.toggle('disabled', !lock.enabled);
  for (const control of document.querySelectorAll('.lock-options select, .lock-options input')) control.disabled = !lock.enabled;
  document.querySelector('#auto-lock').value = String(lock.autoLockMinutes);
  document.querySelector('#lock-on-startup').checked = lock.lockOnStartup;
  document.querySelector('#lock-on-sleep').checked = lock.lockOnSleep;
}

passcodeForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (passcodeNew.value !== passcodeConfirm.value) {
    passcodeFeedback.textContent = 'The new passcodes don’t match.';
    return;
  }
  const result = await window.artemis.setPasscode(passcodeCurrent.value, passcodeNew.value);
  passcodeFeedback.textContent = result.error || (lockState.enabled ? 'Passcode changed.' : 'Browser lock is on. Press ⌃⌘L to lock Artemis.');
  if (!result.error) {
    passcodeForm.reset();
    renderLockSettings(result.lock);
  }
});
document.querySelector('#remove-passcode').addEventListener('click', async () => {
  const result = await window.artemis.removePasscode(passcodeCurrent.value);
  passcodeFeedback.textContent = result.error || 'Browser lock is off.';
  if (!result.error) {
    passcodeForm.reset();
    renderLockSettings(result.lock);
  }
});
document.querySelector('#lock-now').addEventListener('click', () => window.artemis.lockNow());
document.querySelector('#auto-lock').addEventListener('change', async (event) => {
  renderLockSettings(await window.artemis.setLockOption('autoLockMinutes', Number(event.target.value)));
});
for (const [id, key] of [['#lock-on-startup', 'lockOnStartup'], ['#lock-on-sleep', 'lockOnSleep']]) {
  document.querySelector(id).addEventListener('change', async (event) => {
    renderLockSettings(await window.artemis.setLockOption(key, event.target.checked));
  });
}
const passwordsPrivate = document.querySelector('#passwords-private');
const passwordsSetup = document.querySelector('#passwords-setup');
const passwordsLocked = document.querySelector('#passwords-locked');
const passwordsOpen = document.querySelector('#passwords-open');
const passwordsList = document.querySelector('#passwords-list');
const passwordsSearch = document.querySelector('#passwords-search');
let passwordQuery = '';

function renderPasswords(state) {
  if (!state) return;
  const locked = Boolean(state.private || !state.enabled || state.locked);
  passwordsPrivate.hidden = !state.private;
  passwordsSetup.hidden = state.private || state.enabled;
  passwordsLocked.hidden = state.private || !state.enabled || !state.locked;
  passwordsOpen.hidden = locked;
  if (locked) passwordsList.replaceChildren();
  if (!locked) {
    document.querySelector('#passwords-auto-lock').value = String(state.autoLockMinutes);
    window.artemis.listPasswords(passwordQuery).then(renderPasswordList);
  }
}

function renderPasswordList(entries) {
  passwordsList.replaceChildren();
  if (!entries.length) {
    passwordsList.append(emptyState(passwordQuery ? 'No matching passwords.' : 'No saved passwords yet. Sign in on a site and Artemis will offer to save it.'));
    return;
  }
  for (const entry of entries) {
    const row = element('div', 'library-row');
    const copy = element('div', 'library-copy');
    copy.append(element('div', 'library-title', hostOf(entry.origin)), element('div', 'library-meta', entry.username || 'No username'));
    const reveal = element('button', 'library-action', 'Show');
    reveal.type = 'button';
    reveal.addEventListener('click', async () => {
      if (reveal.dataset.shown === '1') {
        reveal.dataset.shown = '';
        reveal.textContent = 'Show';
        copy.querySelector('.library-secret')?.remove();
        return;
      }
      const secret = await window.artemis.revealPassword(entry.id);
      if (!secret) return;
      copy.append(element('div', 'library-meta library-secret', secret));
      reveal.dataset.shown = '1';
      reveal.textContent = 'Hide';
    });
    const copyButton = element('button', 'library-action', 'Copy');
    copyButton.type = 'button';
    copyButton.addEventListener('click', async () => {
      const result = await window.artemis.copyPassword(entry.id);
      if (!result?.ok) return;
      copyButton.textContent = 'Copied';
      setTimeout(() => { copyButton.textContent = 'Copy'; }, 1500);
    });
    const remove = element('button', 'library-remove', '×');
    remove.type = 'button';
    remove.setAttribute('aria-label', `Delete password for ${hostOf(entry.origin)}`);
    remove.addEventListener('click', async () => {
      const result = await window.artemis.removePassword(entry.id);
      if (result?.state) renderPasswords(result.state);
    });
    row.append(copy, reveal, copyButton, remove);
    passwordsList.append(row);
  }
}

passwordsSetup.addEventListener('submit', async (event) => {
  event.preventDefault();
  const password = document.querySelector('#passwords-setup-password').value;
  const confirm = document.querySelector('#passwords-setup-confirm').value;
  const feedback = document.querySelector('#passwords-setup-feedback');
  if (password !== confirm) {
    feedback.textContent = 'Those passwords don’t match.';
    return;
  }
  const result = await window.artemis.setupPasswords(password);
  feedback.textContent = result.error || 'Password lock is on. Saved logins stay on this Mac.';
  if (result.state) {
    passwordsSetup.reset();
    renderPasswords(result.state);
  }
});
passwordsLocked.addEventListener('submit', async (event) => {
  event.preventDefault();
  const result = await window.artemis.unlockPasswords(document.querySelector('#passwords-unlock-password').value);
  document.querySelector('#passwords-unlock-feedback').textContent = result.error || '';
  if (result.state) {
    passwordsLocked.reset();
    renderPasswords(result.state);
  }
});
document.querySelector('#passwords-lock-now').addEventListener('click', async () => {
  renderPasswords(await window.artemis.lockPasswords());
});
passwordsSearch.addEventListener('input', () => {
  passwordQuery = passwordsSearch.value;
  window.artemis.listPasswords(passwordQuery).then(renderPasswordList);
});
document.querySelector('#passwords-auto-lock').addEventListener('change', async (event) => {
  renderPasswords(await window.artemis.setPasswordOption(Number(event.target.value)));
});
document.querySelector('#passwords-change').addEventListener('submit', async (event) => {
  event.preventDefault();
  const result = await window.artemis.changePasswordLock(
    document.querySelector('#passwords-change-current').value,
    document.querySelector('#passwords-change-next').value
  );
  document.querySelector('#passwords-change-feedback').textContent = result.error || 'Password changed.';
  if (!result.error) document.querySelector('#passwords-change').reset();
});
document.querySelector('#passwords-disable').addEventListener('click', async () => {
  const result = await window.artemis.disablePasswords(document.querySelector('#passwords-change-current').value);
  if (result.canceled) return;
  document.querySelector('#passwords-change-feedback').textContent = result.error || 'Password lock is off and saved logins were erased.';
  if (result.state && !result.error) {
    document.querySelector('#passwords-change').reset();
    renderPasswords(result.state);
  }
});
window.artemis.onPasswordsChanged((state) => {
  if (currentSection === 'passwords') renderPasswords(state);
});

window.artemis.onLockChanged(applyLock);
window.artemis.getLock().then(applyLock);

window.artemis.onAppearanceChanged(applyLayoutPreferences);
window.artemis.onBlockerChanged((next) => {
  if (!next) return;
  if (currentSection === 'blocker' && !blockerEditing) updateBlockerCount(next);
  else if (blockerState) blockerState.blocked = next.blocked;
});
window.artemis.onLibraryChanged((kind) => {
  if (kind === 'bookmarks') refreshBookmarkViews();
  if (kind === 'notes') window.artemis.listNotes().then((notes) => { notesNav.hidden = !notes.length; });
});
window.artemis.onLibraryChanged(refreshLibrary);
window.artemis.onDownloadsChanged(applyDownloadSummary);
window.artemis.onDownloadStarted(() => {
  downloadsButton.hidden = false;
  downloadsButton.classList.remove('bounce');
  void downloadsButton.offsetWidth;
  downloadsButton.classList.add('bounce');
});
const whenIdle = (work) => {
  if (typeof requestIdleCallback === 'function') requestIdleCallback(() => work(), { timeout: 900 });
  else setTimeout(work, 240);
};
whenIdle(() => {
  window.artemis.listNotes().then((notes) => { notesNav.hidden = !notes.length; });
  window.artemis.getDownloadSummary().then(applyDownloadSummary);
});

window.artemis.onTabsChanged(render);
window.artemis.onAddressFocus(() => {
  address.focus();
  address.select();
});
window.artemis.onControlPageOpen(openControlPage);
window.artemis.onControlPageClose(hideControlPage);
window.artemis.listTabs().then(render);
window.artemis.getOnboardingState().then((state) => {
  if (state.open) showOnboarding();
});
restoreAppearance();
