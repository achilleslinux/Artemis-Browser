const label = document.querySelector('#label');
const address = document.querySelector('#address');
const kind = window.artemisGuest.kind === 'little' ? 'little' : 'peek';
label.textContent = kind === 'little' ? 'Little Window' : 'Peek';
document.title = label.textContent;

document.querySelector('#open').addEventListener('click', () => window.artemisGuest.open());
document.querySelector('#close').addEventListener('click', () => window.artemisGuest.close());
document.querySelector('#go').addEventListener('submit', (event) => {
  event.preventDefault();
  window.artemisGuest.navigate(address.value);
});
window.artemisGuest.onURL((url) => {
  if (document.activeElement !== address) address.value = url || '';
});
