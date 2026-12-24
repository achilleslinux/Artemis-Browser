const menu = document.querySelector('#menu');
const zoomIn = document.querySelector('#zoom-in');
const zoomOut = document.querySelector('#zoom-out');
const zoomValue = document.querySelector('#zoom-value');
const fullScreen = document.querySelector('#full-screen');
const print = document.querySelector('#print');
const about = document.querySelector('#about');
const find = document.querySelector('#find');
const bookmarkTab = document.querySelector('#bookmark-tab');
const notesItem = document.querySelector('#notes');

function applyFont(stack) {
  if (stack) document.documentElement.style.setProperty('--font-ui', stack);
  else document.documentElement.style.removeProperty('--font-ui');
}

function render(state) {
  if (!state) return;
  applyFont(state.font);
  for (const item of menu.querySelectorAll('[data-command]')) {
    item.disabled = Boolean(state.locked) && item.dataset.command !== 'quit';
  }
  zoomValue.textContent = `${state.zoom}%`;
  zoomValue.disabled = state.locked || !state.canZoom;
  zoomIn.disabled = state.locked || !state.canZoomIn;
  zoomOut.disabled = state.locked || !state.canZoomOut;
  print.disabled = state.locked || !state.canPrint;
  find.disabled = state.locked || !state.canFind;
  bookmarkTab.disabled = state.locked || !state.canBookmark;
  bookmarkTab.querySelector('span').textContent = state.isBookmarked ? 'Remove bookmark' : 'Bookmark this tab';
  notesItem.hidden = !state.hasNotes;
  fullScreen.setAttribute('aria-label', state.isFullScreen ? 'Exit full screen' : 'Enter full screen');
  about.querySelector('span').textContent = `About ${state.appName}`;
  reportMenuSize();
}

function reportMenuSize() {
  window.artemisMenu.resize(Math.ceil(menu.scrollHeight));
}

menu.addEventListener('click', (event) => {
  const item = event.target.closest('[data-command]');
  if (item && !item.disabled) window.artemisMenu.run(item.dataset.command);
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    window.artemisMenu.close();
    return;
  }
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  event.preventDefault();
  const items = [...menu.querySelectorAll('[data-command]:not(:disabled):not([hidden])')];
  const index = items.indexOf(document.activeElement);
  const step = event.key === 'ArrowDown' ? 1 : -1;
  items.at((index + step + items.length) % items.length)?.focus();
});

window.addEventListener('blur', () => document.activeElement?.blur());
window.artemisMenu.onFont((stack) => {
  applyFont(stack);
  reportMenuSize();
});
window.artemisMenu.onState(render);
window.artemisMenu.getState().then(render);
reportMenuSize();
