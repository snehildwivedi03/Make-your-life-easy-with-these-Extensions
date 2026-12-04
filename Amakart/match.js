const STOP = new Set([
  'for', 'with', 'and', 'the', 'of', 'in', 'a', 'an', 'to', 'by', 'pack', 'combo', 'set', 'new', 'latest', 'pcs', 'pc',
  'color', 'colour', 'size', 'free', 'best', 'upto', 'off',
]);
const GENDER = { men: 'm', mens: 'm', man: 'm', boys: 'm', boy: 'm', women: 'w', womens: 'w', woman: 'w', girls: 'w', girl: 'w', ladies: 'w' };

const isSpec = (t) => t.length >= 3 && /\d/.test(t) && /[a-z]/.test(t);

function profile(it) {
  const words = it.title.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ').split(' ')
    .filter((t) => t.length >= 2 && !STOP.has(t));
  const brandWords = new Set((it.brand || '').toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ').split(' '));
  const weights = new Map();
  let gender = '';
  for (const t of words) {
    if (GENDER[t]) gender = gender || GENDER[t];
    weights.set(t, isSpec(t) ? 3 : brandWords.has(t) ? 2 : 1);
  }
  return { weights, gender, specs: [...weights].filter(([, w]) => w === 3).map(([t]) => t) };
}

function similarity(a, b) {
  if (a.gender && b.gender && a.gender !== b.gender) return 0;
  if (a.specs.length && b.specs.length) {
    const shared = a.specs.filter((t) => b.weights.has(t)).length;
    if (shared / Math.min(a.specs.length, b.specs.length) < 0.75) return 0;
  }
  let inter = 0;
  let union = 0;
  for (const [t, w] of a.weights) { union += w; if (b.weights.has(t)) inter += w; }
  for (const [t, w] of b.weights) if (!a.weights.has(t)) union += w;
  return union ? inter / union : 0;
}

// Pairs each Amazon product with its best Flipkart look-alike (one-to-one, highest score first).
export function pairUp(items, threshold = 0.5) {
  const az = items.filter((i) => i.store === 'amazon');
  const fk = items.filter((i) => i.store === 'flipkart');
  const prof = new Map(items.map((i) => [i, profile(i)]));
  const cands = [];
  for (const a of az) {
    for (const f of fk) {
      const ratio = a.price / f.price;
      if (ratio < 0.5 || ratio > 2) continue;
      if (a.brand && f.brand && a.brand !== f.brand) continue;
      const score = similarity(prof.get(a), prof.get(f));
      if (score >= threshold) cands.push({ a, f, score });
    }
  }
  cands.sort((x, y) => y.score - x.score);
  const usedA = new Set();
  const usedF = new Set();
  const pairs = [];
  for (const c of cands) {
    if (usedA.has(c.a) || usedF.has(c.f)) continue;
    usedA.add(c.a);
    usedF.add(c.f);
    pairs.push({ ...c, index: Math.min(items.indexOf(c.a), items.indexOf(c.f)) });
  }
  return pairs.sort((x, y) => x.index - y.index);
}
