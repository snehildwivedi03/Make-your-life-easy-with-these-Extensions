export const inr = (n) => `₹${Math.round(n).toLocaleString('en-IN')}`;

export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) {
    if (c == null || c === false) continue;
    el.append(c.nodeType ? c : document.createTextNode(c));
  }
  return el;
}

export const loadCart = async () => (await chrome.storage.local.get('cart')).cart || [];
export const saveCart = (cart) => chrome.storage.local.set({ cart });

export const cartFields = (it) => ({
  store: it.store, title: it.title, price: it.price, mrp: it.mrp || null, rating: it.rating || null,
  reviews: it.reviews || null, image: it.image || '', link: it.link, qty: 1,
});

export const cartCount = (cart) => cart.reduce((n, it) => n + it.qty, 0);

export function summaryText(cart, storeNames) {
  const when = new Date().toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
  const lines = ['AMAKART WISHLIST SUMMARY', `Created: ${when}`, `Items: ${cart.length} (${cartCount(cart)} units)`, ''];
  let total = 0;
  let mrpTotal = 0;
  for (const key of Object.keys(storeNames)) {
    const rows = cart.filter((it) => it.store === key);
    if (!rows.length) continue;
    const sub = rows.reduce((n, it) => n + it.price * it.qty, 0);
    lines.push(`${storeNames[key].toUpperCase()} (${inr(sub)})`);
    rows.forEach((it, i) => {
      const rate = it.rating ? `, ${it.rating.toFixed(1)} stars${it.reviews ? ` (${it.reviews.toLocaleString('en-IN')} ratings)` : ''}` : '';
      lines.push(`${i + 1}. ${it.title}`, `   ${inr(it.price)} x ${it.qty} = ${inr(it.price * it.qty)}${rate}`, `   ${it.link}`);
    });
    lines.push('');
    total += sub;
    mrpTotal += rows.reduce((n, it) => n + (it.mrp || it.price) * it.qty, 0);
  }
  lines.push(`TOTAL: ${inr(total)}`);
  if (mrpTotal > total) lines.push(`You save ${inr(mrpTotal - total)} against listed MRP.`);
  lines.push('', 'Prices were captured at search time and may have changed. Check the seller and return policy before paying.');
  return lines.join('\n');
}
