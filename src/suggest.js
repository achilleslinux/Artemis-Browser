const list = document.querySelector('#suggestions');

function paint(payload) {
  const items = Array.isArray(payload?.items) ? payload.items : [];
  const index = Number(payload?.index);
  const look = payload?.look || {};
  if (look.tint) document.documentElement.style.setProperty('--suggest-tint', look.tint);
  if (look.radius) document.documentElement.style.setProperty('--suggest-radius', `${look.radius}px`);
  if (look.color) document.documentElement.style.setProperty('--suggest-ink', look.color);
  if (look.muted) document.documentElement.style.setProperty('--suggest-muted', look.muted);
  if (look.font) document.documentElement.style.setProperty('--font-ui', look.font);
  else document.documentElement.style.removeProperty('--font-ui');
  list.replaceChildren(...items.map((item, itemIndex) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `suggest-item${itemIndex === index ? ' active' : ''}`;
    button.setAttribute('role', 'option');
    button.setAttribute('aria-selected', String(itemIndex === index));
    const mark = document.createElement('span');
    mark.className = 'suggest-mark';
    mark.textContent = item.kind === 'history' ? '◷' : '⌕';
    const copy = document.createElement('span');
    copy.className = 'suggest-copy';
    const title = document.createElement('span');
    title.className = 'suggest-title';
    title.textContent = item.title || item.url || '';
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
      window.artemisSuggest.choose(item);
    });
    return button;
  }));
}

window.artemisSuggest.onItems(paint);
