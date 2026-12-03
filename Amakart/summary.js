import { STORES, isTrustedUrl } from './providers.js';
import { cartCount, h, inr, loadCart, saveCart, summaryText } from './util.js';

const $ = (id) => document.getElementById(id);
const storeNames = Object.fromEntries(Object.values(STORES).map((s) => [s.id, s.name]));
let cart = [];

function setQty(it, qty) {
  it.qty = Math.min(99, Math.max(1, qty));
  commit();
}

function removeItem(it) {
  cart = cart.filter((c) => c.link !== it.link);
  commit();
}

function commit() {
  saveCart(cart);
  render();
}

function row(it) {
  const s = STORES[it.store];
  const link = isTrustedUrl(it.link) ? it.link : null;
  return h('li', { class: 'cart-row', style: `--c:${s.color}` },
    h('a', { class: 'cart-thumb', href: link, target: '_blank', rel: 'noopener noreferrer', 'aria-hidden': 'true', tabindex: '-1' },
      it.image ? h('img', { src: it.image, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }) : h('span', { class: 'noimg', text: '🛍' })),
    h('div', { class: 'cart-info' },
      h('span', { class: `store-tag inline ${s.id}`, text: s.name }),
      h('a', { class: 'title', href: link, target: '_blank', rel: 'noopener noreferrer', title: it.title, text: it.title }),
      h('div', { class: 'meta' },
        it.rating ? h('span', { class: `rating ${it.rating >= 4 ? '' : it.rating >= 3 ? 'mid' : 'low'}`, text: `${it.rating.toFixed(1)} ★` }) : null,
        it.reviews ? h('span', { text: `(${it.reviews.toLocaleString('en-IN')})` }) : null,
        it.mrp ? h('s', { text: inr(it.mrp) }) : null)),
    h('div', { class: 'cart-side' },
      h('b', { class: 'line-price', text: inr(it.price * it.qty) }),
      h('div', { class: 'stepper', role: 'group', 'aria-label': 'Quantity' },
        h('button', { type: 'button', 'aria-label': 'Decrease quantity', onclick: () => setQty(it, it.qty - 1), text: '−' }),
        h('span', { 'aria-live': 'polite', text: String(it.qty) }),
        h('button', { type: 'button', 'aria-label': 'Increase quantity', onclick: () => setQty(it, it.qty + 1), text: '+' }))),
    h('button', { type: 'button', class: 'x', title: 'Remove from cart', 'aria-label': `Remove ${it.title} from cart`, onclick: () => removeItem(it), text: '×' }));
}

function render() {
  const empty = !cart.length;
  $('items').replaceChildren(...cart.map(row));
  $('empty').hidden = !empty;
  $('totals').hidden = empty;
  $('clearCart').hidden = empty;
  $('itemCount').textContent = empty ? '' : `${cart.length} item${cart.length > 1 ? 's' : ''}, ${cartCount(cart)} units`;
  $('copyText').disabled = $('download').disabled = empty;

  const total = cart.reduce((n, it) => n + it.price * it.qty, 0);
  const mrp = cart.reduce((n, it) => n + (it.mrp || it.price) * it.qty, 0);
  const perStore = Object.keys(STORES).map((k) => [k, cart.filter((it) => it.store === k).reduce((n, it) => n + it.price * it.qty, 0)]).filter(([, v]) => v);
  $('totals').replaceChildren(
    ...perStore.flatMap(([k, v]) => [h('dt', { text: `${storeNames[k]} subtotal` }), h('dd', { text: inr(v) })]),
    ...(mrp > total ? [h('dt', { class: 'save', text: 'You save vs MRP' }), h('dd', { class: 'save', text: inr(mrp - total) })] : []),
    h('dt', { class: 'grand', text: 'Total' }), h('dd', { class: 'grand', text: inr(total) }));

  $('text').value = empty ? 'Nothing to summarise yet.' : summaryText(cart, storeNames);
}

$('clearCart').addEventListener('click', () => {
  if (confirm('Remove all items from the cart?')) { cart = []; commit(); }
});

$('copyText').addEventListener('click', async (e) => {
  await navigator.clipboard.writeText($('text').value);
  const btn = e.currentTarget;
  btn.textContent = 'Copied ✓';
  setTimeout(() => { btn.textContent = 'Copy text'; }, 1500);
});

$('download').addEventListener('click', () => {
  const url = URL.createObjectURL(new Blob([$('text').value], { type: 'text/plain' }));
  const a = h('a', { href: url, download: 'amakart-summary.txt' });
  a.click();
  URL.revokeObjectURL(url);
});

chrome.storage.onChanged.addListener((changes) => {
  if (changes.cart) { cart = changes.cart.newValue || []; render(); }
});

(async () => { cart = await loadCart(); render(); })();
