import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { Glass } from 'glisse';

// Decorative React islands preserve native controls, focus and existing IPC.
// No glass layer participates in mouse hit-testing or the accessibility tree.
const selector = '.address-form, .new-tab-address-form, .tab, .icon-button, .site-dial, .settings-card, .extension-card, .web-store-card';
const mounted = new Map();
function reconcile() {
  for (const [element, root] of mounted) {
    if (!element.isConnected) { root.unmount(); mounted.delete(element); }
  }
  for (const element of document.querySelectorAll(selector)) {
    if (mounted.has(element)) continue;
    const host = document.createElement('span');
    host.className = 'glisse-mount';
    host.setAttribute('aria-hidden', 'true');
    element.classList.add('glisse-surface');
    element.prepend(host);
    const root = createRoot(host);
    root.render(createElement(Glass, { className: 'artemis-glass' }));
    mounted.set(element, root);
  }
}
let pending = false;
const observer = new MutationObserver(records => {
  if (!records.some(record => !record.target.closest?.('.glisse-mount')) || pending) return;
  pending = true;
  requestAnimationFrame(() => { pending = false; reconcile(); });
});
reconcile();
observer.observe(document.body, { childList: true, subtree: true });
window.addEventListener('pagehide', () => {
  observer.disconnect();
  for (const root of mounted.values()) root.unmount();
  mounted.clear();
}, { once: true });
