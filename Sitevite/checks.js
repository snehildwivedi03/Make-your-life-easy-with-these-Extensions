// Pure analysis helpers: each returns findings; background.js gathers the data.

export const POINTS = { critical: 30, high: 15, medium: 7, low: 2, info: 0 };

export const CATEGORIES = [
  { id: 'transport', name: 'Transport' },
  { id: 'headers', name: 'Security headers' },
  { id: 'cookies', name: 'Cookies and storage' },
  { id: 'exposure', name: 'Exposed files' },
  { id: 'content', name: 'Page content' },
  { id: 'network', name: 'Network requests' }
];

export const fail = (cat, id, sev, title, detail, fix) =>
  ({ cat, id, status: 'fail', sev, title, detail, fix, points: POINTS[sev] });
export const pass = (cat, id, title, detail = '') =>
  ({ cat, id, status: 'pass', sev: 'none', title, detail, points: 0 });
export const info = (cat, id, title, detail = '') =>
  ({ cat, id, status: 'info', sev: 'info', title, detail, points: 0 });

const hostOf = (u) => { try { return new URL(u).hostname; } catch { return ''; } };
const stripQuery = (u) => { try { const x = new URL(u); return x.origin + x.pathname; } catch { return u; } };
const list = (a, n = 6) => a.slice(0, n).join(', ') + (a.length > n ? ` and ${a.length - n} more` : '');
const SESSION_LIKE = /sess|token|auth|jwt|^sid$|login|user/i;
const HEADERS_FIX = 'Netlify: add a [[headers]] block for "/*" in netlify.toml (or a _headers file).';

// ---------- transport ----------
export function analyzeTransport({ isHttps, httpState, headers }) {
  const out = [];
  const C = 'transport';
  if (!isHttps) {
    out.push(fail(C, 'https', 'high', 'Site is not served over HTTPS',
      'Traffic, cookies and credentials can be read or modified on the network.',
      'Use the HTTPS URL. Netlify provides free certificates; enable "Force HTTPS" in Domain settings.'));
    return out;
  }
  out.push(pass(C, 'https', 'Served over HTTPS'));

  if (httpState === 'plain') {
    out.push(fail(C, 'http-redirect', 'high', 'HTTP does not redirect to HTTPS',
      'The plain HTTP version of the site answers directly without upgrading.',
      'Enable "Force HTTPS" under Netlify Domain management > HTTPS.'));
  } else if (httpState === 'redirects') {
    out.push(pass(C, 'http-redirect', 'HTTP is redirected to HTTPS'));
  } else if (httpState === 'unreachable') {
    out.push(pass(C, 'http-redirect', 'Plain HTTP is not reachable'));
  }

  const hsts = headers?.['strict-transport-security'];
  if (!hsts) {
    out.push(fail(C, 'hsts', 'medium', 'Strict-Transport-Security header missing',
      'Browsers are not told to always use HTTPS, so first visits and stripped links can be downgraded.',
      `${HEADERS_FIX} Strict-Transport-Security = "max-age=31536000; includeSubDomains"`));
  } else {
    const age = Number(/max-age=(\d+)/i.exec(hsts)?.[1] || 0);
    if (age < 15552000) {
      out.push(fail(C, 'hsts', 'low', 'HSTS max-age is short',
        `max-age is ${age} seconds. At least 180 days (15552000) is recommended.`,
        'Raise max-age to 31536000.'));
    } else {
      out.push(pass(C, 'hsts', 'HSTS enabled', hsts));
      if (!/includesubdomains/i.test(hsts)) {
        out.push(info(C, 'hsts-sub', 'HSTS does not cover subdomains', 'Add includeSubDomains if all subdomains use HTTPS.'));
      }
    }
  }
  return out;
}

// ---------- headers ----------
function parseCsp(v) {
  const d = {};
  for (const part of v.split(';')) {
    const [n, ...vals] = part.trim().split(/\s+/);
    if (n) d[n.toLowerCase()] = vals;
  }
  return d;
}

export function analyzeHeaders(h) {
  const out = [];
  const C = 'headers';
  if (!h) {
    out.push(info(C, 'no-main', 'Main document headers were not captured', 'Reload the tab and scan again.'));
    return out;
  }

  const csp = h['content-security-policy'];
  const cspRo = h['content-security-policy-report-only'];
  if (!csp) {
    out.push(fail(C, 'csp', 'medium',
      cspRo ? 'Content-Security-Policy is report-only' : 'Content-Security-Policy header missing',
      'Without an enforced CSP, any injected script runs with full access to the page.',
      `${HEADERS_FIX} Content-Security-Policy = "default-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'"`));
  } else {
    const d = parseCsp(csp);
    const script = d['script-src'] || d['default-src'] || [];
    const issues = [];
    if (script.includes("'unsafe-inline'") && !script.some((s) => s.startsWith("'nonce-") || s === "'strict-dynamic'")) issues.push("script-src allows 'unsafe-inline'");
    if (script.includes("'unsafe-eval'")) issues.push("script-src allows 'unsafe-eval'");
    if (script.some((s) => s === '*' || s === 'https:' || s === 'http:' || s === 'data:')) issues.push('script-src allows a broad source (* / https: / data:)');
    if (!d['object-src'] && !d['default-src']) issues.push('object-src is not restricted');
    if (!d['base-uri']) issues.push('base-uri is not set');
    if (issues.length) {
      out.push(fail(C, 'csp', 'low', 'Content-Security-Policy is weak', issues.join('; ') + '.',
        'Tighten the policy: avoid unsafe-inline/unsafe-eval, use nonces or hashes, set object-src and base-uri.'));
    } else {
      out.push(pass(C, 'csp', 'Content-Security-Policy enforced'));
    }
  }

  const fa = csp && /frame-ancestors/i.test(csp);
  if (!h['x-frame-options'] && !fa) {
    out.push(fail(C, 'frame', 'medium', 'Clickjacking protection missing',
      'The site can be embedded in a frame on another origin.',
      `${HEADERS_FIX} X-Frame-Options = "DENY" (or CSP frame-ancestors).`));
  } else {
    out.push(pass(C, 'frame', 'Framing is restricted'));
  }

  if (!/nosniff/i.test(h['x-content-type-options'] || '')) {
    out.push(fail(C, 'nosniff', 'low', 'X-Content-Type-Options missing',
      'Browsers may MIME-sniff responses and run content as a different type.',
      `${HEADERS_FIX} X-Content-Type-Options = "nosniff"`));
  } else out.push(pass(C, 'nosniff', 'MIME sniffing disabled'));

  if (!h['referrer-policy']) {
    out.push(fail(C, 'referrer', 'low', 'Referrer-Policy missing',
      'Full URLs (possibly with tokens in the query) can leak to other sites.',
      `${HEADERS_FIX} Referrer-Policy = "strict-origin-when-cross-origin"`));
  } else out.push(pass(C, 'referrer', 'Referrer-Policy set', h['referrer-policy']));

  if (!h['permissions-policy']) {
    out.push(fail(C, 'permissions', 'low', 'Permissions-Policy missing',
      'Browser features such as camera, microphone and geolocation are not explicitly restricted.',
      `${HEADERS_FIX} Permissions-Policy = "camera=(), microphone=(), geolocation=()"`));
  } else out.push(pass(C, 'permissions', 'Permissions-Policy set'));

  const leaks = [];
  if (h['x-powered-by']) leaks.push(`X-Powered-By: ${h['x-powered-by']}`);
  if (h.server && /\d+\.\d+/.test(h.server)) leaks.push(`Server: ${h.server}`);
  if (leaks.length) {
    out.push(fail(C, 'leak', 'low', 'Server technology is disclosed', leaks.join('; '),
      'Remove or genericise these headers at the origin or proxy.'));
  } else out.push(pass(C, 'leak', 'No server version disclosure'));

  const acao = h['access-control-allow-origin'];
  if (acao === 'null') {
    out.push(fail(C, 'cors-null', 'medium', 'CORS allows the "null" origin',
      'Sandboxed iframes and local files can read responses from this site.', 'Allow only explicit origins.'));
  } else if (acao === '*') {
    out.push(info(C, 'cors-any', 'Main page allows any origin via CORS', 'Fine for public static content, risky if cookies or private data are involved.'));
  }

  if (h.server === 'Netlify' || h['x-nf-request-id']) {
    out.push(info(C, 'netlify', 'Netlify hosting detected', 'Netlify does not add most security headers by default; they must be configured.'));
  }
  return out;
}

// ---------- cookies and storage ----------
function parseCookie(s) {
  const [nv, ...attrs] = s.split(';').map((x) => x.trim());
  const i = nv.indexOf('=');
  const c = { name: i < 0 ? nv : nv.slice(0, i), secure: false, httpOnly: false, sameSite: null };
  for (const a of attrs) {
    const l = a.toLowerCase();
    if (l === 'secure') c.secure = true;
    else if (l === 'httponly') c.httpOnly = true;
    else if (l.startsWith('samesite=')) c.sameSite = l.slice(9);
  }
  return c;
}

export function analyzeCookies({ setCookies, isHttps, jsCookies = [], storageKeys = [] }) {
  const out = [];
  const C = 'cookies';
  const cookies = setCookies.map(parseCookie).filter((c) => c.name);

  if (!cookies.length) {
    out.push(info(C, 'none', 'No cookies were set during page load'));
  } else {
    const group = (pred) => cookies.filter(pred).map((c) => c.name);
    const sev = (names) => (names.some((n) => SESSION_LIKE.test(n)) ? 'medium' : 'low');

    const noSecure = isHttps ? group((c) => !c.secure) : [];
    if (noSecure.length) out.push(fail(C, 'secure', sev(noSecure), 'Cookies without the Secure flag', list(noSecure),
      'Add the Secure attribute so cookies are never sent over HTTP.'));
    const noHttpOnly = group((c) => !c.httpOnly);
    if (noHttpOnly.length) out.push(fail(C, 'httponly', sev(noHttpOnly), 'Cookies without the HttpOnly flag', list(noHttpOnly),
      'Add HttpOnly so scripts (and XSS payloads) cannot read the cookie.'));
    const noSame = group((c) => !c.sameSite || (c.sameSite === 'none' && !c.secure));
    if (noSame.length) out.push(fail(C, 'samesite', 'low', 'Cookies without a safe SameSite value', list(noSame),
      'Set SameSite=Lax or Strict.'));
    if (!noSecure.length && !noHttpOnly.length && !noSame.length) out.push(pass(C, 'flags', 'Cookie flags are set correctly'));
  }

  const readable = jsCookies.filter((n) => SESSION_LIKE.test(n));
  if (readable.length) {
    out.push(fail(C, 'js-cookie', 'medium', 'Session-like cookies are readable from JavaScript', list(readable),
      'Store session identifiers in HttpOnly cookies.'));
  }

  const tokens = storageKeys.filter((k) => /token|jwt|auth|session|secret|password/i.test(k));
  if (tokens.length) {
    out.push(fail(C, 'storage', 'low', 'Credential-like data in web storage', list(tokens),
      'Anything in localStorage/sessionStorage can be stolen by an XSS payload. Prefer HttpOnly cookies.'));
  }
  return out;
}

// ---------- DOM content ----------
export function analyzeContent(dom, origin, isHttps) {
  const out = [];
  const C = 'content';
  if (!dom) {
    out.push(info(C, 'no-dom', 'Page content could not be inspected'));
    return out;
  }

  if (isHttps) {
    const active = dom.insecure.filter((i) => i.kind !== 'image').map((i) => i.url);
    const passive = dom.insecure.filter((i) => i.kind === 'image').map((i) => i.url);
    if (active.length) out.push(fail(C, 'mixed-active', 'high', 'Insecure (HTTP) scripts, styles, frames or forms',
      list(active.map(stripQuery)), 'Load every resource over HTTPS.'));
    if (passive.length) out.push(fail(C, 'mixed-passive', 'low', 'Insecure (HTTP) images', list(passive.map(stripQuery)),
      'Load images over HTTPS.'));
    if (!active.length && !passive.length) out.push(pass(C, 'mixed', 'No mixed content in the page'));
  }

  const pwForms = dom.forms.filter((f) => f.hasPassword && (!isHttps || /^http:/i.test(f.action)));
  if (pwForms.length) {
    out.push(fail(C, 'pw-http', 'high', 'Password field submitted over HTTP', list(pwForms.map((f) => f.action || '(current page)')),
      'Serve and submit login forms over HTTPS only.'));
  }

  const noSri = [];
  for (const s of dom.subresources) {
    if (hostOf(s.url) && new URL(s.url).origin !== origin && !s.integrity) noSri.push(hostOf(s.url));
  }
  const hosts = [...new Set(noSri)];
  if (hosts.length) {
    out.push(fail(C, 'sri', 'low', 'Third-party scripts or styles without Subresource Integrity', list(hosts),
      'Add integrity="sha384-..." and crossorigin to third-party tags, or self-host them.'));
  } else out.push(pass(C, 'sri', 'No unprotected third-party scripts or styles'));

  const frames = [...new Set(dom.iframes.filter((f) => f && hostOf(f) && new URL(f).origin !== origin).map(hostOf))];
  if (frames.length) out.push(info(C, 'frames', 'Third-party frames embedded', list(frames)));
  if (dom.generator) out.push(info(C, 'generator', 'Generator meta tag discloses framework', dom.generator));
  return out;
}

// ---------- secrets in client code ----------
const SECRET_PATTERNS = [
  { name: 'AWS access key ID', re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, sev: 'critical' },
  { name: 'Private key block', re: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/g, sev: 'critical' },
  { name: 'Stripe secret key', re: /\b[sr]k_live_[0-9a-zA-Z]{16,}/g, sev: 'critical' },
  { name: 'GitHub token', re: /\bgh[pousr]_[0-9A-Za-z]{36,}\b/g, sev: 'critical' },
  { name: 'SendGrid API key', re: /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/g, sev: 'critical' },
  { name: 'Slack token', re: /\bxox[abprs]-[0-9A-Za-z-]{10,}/g, sev: 'high' },
  { name: 'Google API key (restrict by referrer)', re: /\bAIza[0-9A-Za-z_-]{35}\b/g, sev: 'low' },
  { name: 'Possible hard-coded secret', re: /(?:secret|passwd|password|api[_-]?secret|private[_-]?key)["']?\s*[:=]\s*["'][A-Za-z0-9_\-/+=]{16,}["']/gi, sev: 'low' }
];
const JWT_RE = /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g;

function jwtPayload(t) {
  try {
    const p = t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(p.padEnd(Math.ceil(p.length / 4) * 4, '=')));
  } catch { return null; }
}

const redact = (s) => `${s.slice(0, 6)}... (${s.length} chars)`;

export function analyzeSecrets(sources) {
  const C = 'content';
  const hits = new Map();
  const add = (name, sev, src, sample) => {
    const h = hits.get(name) || { sev, items: [] };
    if (h.items.length < 4 && !h.items.some((i) => i.sample === sample)) h.items.push({ src, sample });
    hits.set(name, h);
  };

  for (const { name: src, text } of sources) {
    for (const p of SECRET_PATTERNS) {
      for (const m of text.matchAll(p.re)) add(p.name, p.sev, src, redact(m[0]));
    }
    for (const m of text.matchAll(JWT_RE)) {
      const role = jwtPayload(m[0])?.role;
      if (role === 'service_role') add('Supabase service_role key', 'critical', src, redact(m[0]));
      else if (role === 'anon') add('Supabase anon key (public by design, needs RLS)', 'info', src, redact(m[0]));
      else add('Embedded JWT', 'low', src, redact(m[0]));
    }
  }

  const out = [];
  for (const [name, h] of hits) {
    const detail = h.items.map((i) => `${i.sample} in ${i.src}`).join('; ');
    const srcs = [...new Set(h.items.map((i) => i.src))];
    let f;
    if (h.sev === 'info') {
      f = info(C, `secret:${name}`, name, detail);
    } else {
      f = fail(C, `secret:${name}`, h.sev, `${name} found in client code`, detail,
        h.sev === 'critical' || h.sev === 'high'
          ? 'Revoke and rotate the key immediately and move it to a server-side function or Netlify environment variable.'
          : 'Confirm this value is meant to be public and is restricted.');
    }
    f.srcs = srcs;
    out.push(f);
  }
  if (!out.some((f) => f.status === 'fail')) out.push(pass(C, 'secrets', 'No secrets found in page or script source'));
  return out;
}

// ---------- exposed files ----------
const notHtml = (t) => !/^\s*<(!doctype|html|head|body|script)/i.test(t);

export const PROBES = [
  { id: 'env', sev: 'critical', title: 'Environment file is publicly readable',
    paths: ['/.env', '/.env.local', '/.env.production', '/.env.development', '/.env.backup'],
    ok: (t) => notHtml(t) && /^\s*(export\s+)?[A-Za-z_][A-Za-z0-9_]*\s*=\s*\S+/m.test(t),
    fix: 'Remove it from the publish directory, rotate every secret inside, and keep it in .gitignore.' },
  { id: 'git', sev: 'critical', title: 'Git repository metadata is exposed',
    paths: ['/.git/config', '/.git/HEAD'],
    ok: (t) => /\[core\]/.test(t) || /^ref:\s*refs\//.test(t.trim()),
    fix: 'Publish only the build output directory, never the repository root.' },
  { id: 'key', sev: 'critical', title: 'Private key file is publicly readable',
    paths: ['/id_rsa', '/.ssh/id_rsa', '/private.key', '/server.key'],
    ok: (t) => /-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(t),
    fix: 'Delete the file and replace the key pair.' },
  { id: 'sql', sev: 'critical', title: 'Database dump is publicly readable',
    paths: ['/backup.sql', '/dump.sql', '/database.sql', '/db.sql'],
    ok: (t) => notHtml(t) && /CREATE TABLE|INSERT INTO|DROP TABLE/i.test(t),
    fix: 'Delete the dump from the publish directory and rotate any credentials stored in the database.' },
  { id: 'htpasswd', sev: 'critical', title: '.htpasswd is publicly readable',
    paths: ['/.htpasswd'],
    ok: (t) => notHtml(t) && /\$apr1\$|\$2[aby]\$|\{SHA\}/.test(t),
    fix: 'Delete the file and reset the passwords it contained.' },
  { id: 'npmrc', sev: 'high', title: '.npmrc is publicly readable',
    paths: ['/.npmrc'],
    ok: (t) => notHtml(t) && /_authToken|registry\s*=/.test(t),
    fix: 'Delete the file and revoke any npm token it held.' },
  { id: 'zip', sev: 'high', title: 'Archive backup is publicly downloadable',
    paths: ['/backup.zip', '/site.zip', '/www.zip', '/source.zip'],
    ok: (_t, b) => b[0] === 0x50 && b[1] === 0x4b && b[2] === 3 && b[3] === 4,
    fix: 'Remove archives from the publish directory.' },
  { id: 'toml', sev: 'medium', title: 'netlify.toml is publicly readable',
    paths: ['/netlify.toml'],
    ok: (t) => notHtml(t) && /^\s*\[\[?(build|redirects|headers|context|functions|dev)/m.test(t),
    fix: 'Do not copy config files into the publish directory.' },
  { id: 'pkg', sev: 'low', title: 'package.json is publicly readable',
    paths: ['/package.json'],
    ok: (t) => /^\s*\{/.test(t) && /"(name|dependencies|scripts|version)"\s*:/.test(t),
    fix: 'Do not publish project manifests; they reveal dependency versions.' },
  { id: 'lock', sev: 'low', title: 'Lock file is publicly readable',
    paths: ['/package-lock.json', '/yarn.lock', '/pnpm-lock.yaml'],
    ok: (t) => /"lockfileVersion"|^# yarn lockfile|^lockfileVersion:/m.test(t),
    fix: 'Do not publish lock files.' },
  { id: 'vscode', sev: 'low', title: 'Editor settings are publicly readable',
    paths: ['/.vscode/settings.json'],
    ok: (t) => notHtml(t) && /^\s*\{/.test(t),
    fix: 'Do not publish dot-directories.' },
  { id: 'ds', sev: 'low', title: '.DS_Store reveals directory contents',
    paths: ['/.DS_Store'],
    ok: (_t, b) => b.length > 8 && String.fromCharCode(...b.slice(4, 8)) === 'Bud1',
    fix: 'Delete .DS_Store files from the publish directory.' },
  { id: 'cms', sev: 'low', title: 'CMS admin page is reachable',
    paths: ['/admin/'],
    ok: (t) => /netlify-cms|decap-cms|netlify-identity|sveltia/i.test(t),
    fix: 'Confirm editors must authenticate and that Netlify Identity signup is invite-only.' }
];

export function analyzeProbes(found, checkedCount) {
  const C = 'exposure';
  const out = [];
  for (const p of PROBES) {
    const hit = found.filter((f) => f.probe === p.id).map((f) => f.path);
    if (hit.length) {
      const f = fail(C, `probe:${p.id}`, p.sev, p.title, `Readable without authentication: ${list(hit)}`, p.fix);
      f.paths = hit;
      out.push(f);
    }
  }
  if (!out.length) out.push(pass(C, 'probes', `No sensitive files exposed (${checkedCount} paths checked)`));
  return out;
}

export function analyzeSourceMaps({ maps, withContent }) {
  const C = 'exposure';
  if (!maps.length) return [pass(C, 'maps', 'No public source maps')];
  const f = fail(C, 'maps', withContent ? 'medium' : 'low', 'Source maps are publicly downloadable',
    `${maps.length} map file(s)${withContent ? ' that embed original source code' : ''}: ${list(maps.map(stripQuery), 3)}`,
    'Disable production source maps in the build (Vite: build.sourcemap = false) or do not deploy .map files.');
  f.urls = maps;
  return [f];
}

export function analyzeIdentity(state) {
  const C = 'exposure';
  if (state === 'open') {
    return [fail(C, 'identity', 'medium', 'Netlify Identity allows open signup',
      'Anyone can register an account on this site.',
      'Netlify > Site settings > Identity > Registration: set to "Invite only" unless public signup is intended.')];
  }
  if (state === 'invite') return [info(C, 'identity', 'Netlify Identity is enabled with signup disabled')];
  return [];
}

// ---------- network replays ----------
export function analyzeReplays(results, externalApiHosts) {
  const C = 'network';
  const out = [];
  if (!results.length) {
    out.push(info(C, 'api', 'No API calls were observed while the page loaded'));
    return out;
  }
  const open = results.filter((r) => r.status >= 200 && r.status < 300);
  const guarded = results.filter((r) => r.status === 401 || r.status === 403);
  const sensitive = open.filter((r) => r.sensitive);

  if (sensitive.length) {
    const f = fail(C, 'api-sensitive', 'medium', 'Anonymous requests return sensitive-looking fields',
      list(sensitive.map((r) => stripQuery(r.url)), 4),
      'Require authentication and return only the fields the caller needs.');
    f.urls = sensitive.map((r) => r.url);
    out.push(f);
  }
  if (open.length) {
    const f = info(C, 'api-open', `${open.length} API endpoint(s) answer without credentials`,
      list(open.map((r) => `${r.status} ${stripQuery(r.url)}`), 6) + '. Confirm each one is meant to be public.');
    f.urls = open.map((r) => r.url);
    out.push(f);
  }
  if (guarded.length) {
    out.push(pass(C, 'api-guarded', `${guarded.length} API endpoint(s) reject anonymous requests`,
      list(guarded.map((r) => `${r.status} ${stripQuery(r.url)}`), 6)));
  }
  if (!sensitive.length) out.push(pass(C, 'api-clean', 'No sensitive fields exposed by anonymous API calls'));
  if (externalApiHosts.length) out.push(info(C, 'api-hosts', 'Third-party hosts contacted', list(externalApiHosts, 8)));
  return out;
}

// ---------- report ----------
export function labelFor(score) {
  if (score >= 90) return 'Strong';
  if (score >= 75) return 'Good';
  if (score >= 50) return 'Needs work';
  return 'Poor';
}

const HEADER_REPRO = {
  hsts: 'No strict-transport-security line (or a very small max-age).',
  csp: 'No content-security-policy line (or a weak one).',
  frame: 'No x-frame-options line and no frame-ancestors in the CSP.',
  nosniff: 'No x-content-type-options: nosniff line.',
  referrer: 'No referrer-policy line.',
  permissions: 'No permissions-policy line.',
  leak: 'A server or x-powered-by line that exposes a technology or version.',
  'cors-null': 'access-control-allow-origin: null',
  secure: 'A set-cookie line without Secure.',
  httponly: 'A set-cookie line without HttpOnly.',
  samesite: 'A set-cookie line without SameSite.'
};

const CONSOLE_REPRO = {
  'js-cookie': ['document.cookie', 'Session-like cookie names appear in the output.'],
  storage: ['Object.keys(localStorage).concat(Object.keys(sessionStorage))', 'Token or auth-like keys appear in the output.'],
  'mixed-active': ["[...document.querySelectorAll('[src],[href],[action]')].map(e => e.getAttribute('src') || e.getAttribute('href') || e.getAttribute('action')).filter(u => /^http:/i.test(u))", 'Any http:// URL is listed.'],
  'mixed-passive': ["[...document.images].map(i => i.getAttribute('src')).filter(u => /^http:/i.test(u))", 'Any http:// URL is listed.'],
  sri: ["[...document.querySelectorAll('script[src],link[rel~=stylesheet]')].filter(e => !e.integrity && new URL(e.src || e.href).origin !== location.origin).map(e => e.src || e.href)", 'Third-party URLs are listed.'],
  'pw-http': ["[...document.forms].filter(f => f.querySelector('input[type=password]')).map(f => f.action)", 'The form action is http:// or the page itself is http://.']
};

function reproFor(f, origin) {
  const host = new URL(origin).host;
  const curl = (u) => `curl.exe -s ${u}`;
  if (HEADER_REPRO[f.id]) return { cmd: `curl.exe -sI ${origin}/`, expect: HEADER_REPRO[f.id] };
  if (CONSOLE_REPRO[f.id]) return { cmd: CONSOLE_REPRO[f.id][0], expect: CONSOLE_REPRO[f.id][1], where: 'Run in the DevTools Console of the site tab' };
  if (f.id === 'http-redirect') return { cmd: `curl.exe -sI http://${host}/`, expect: 'Should answer 301/308 with a Location: https:// header. It answers 200 instead.' };
  if (f.id === 'https') return { cmd: `curl.exe -sI http://${host}/`, expect: 'The site responds on plain HTTP.' };
  if (f.id === 'identity') return { cmd: curl(`${origin}/.netlify/identity/settings`), expect: 'JSON containing "disable_signup":false.' };
  if (f.id.startsWith('probe:') && f.paths?.length) {
    return { cmd: f.paths.slice(0, 3).map((p) => curl(origin + p)).join('\n'), expect: 'File content is returned instead of a 404 or the app shell.' };
  }
  if (f.id === 'maps' && f.urls?.length) {
    return { cmd: f.urls.slice(0, 2).map((u) => `curl.exe -s -r 0-300 ${u}`).join('\n'), expect: 'JSON starting with {"version":3,"sources":...' };
  }
  if (f.id.startsWith('secret:') && f.srcs?.length) {
    return { cmd: f.srcs.slice(0, 2).map((s) => curl(s === 'page HTML' ? `${origin}/` : origin + s)).join('\n'), expect: 'Search the output for the redacted prefix shown in the details.' };
  }
  if ((f.id === 'api-sensitive' || f.id === 'api-open') && f.urls?.length) {
    return { cmd: f.urls.slice(0, 3).map((u) => `curl.exe -s -i "${u}"`).join('\n'), expect: 'HTTP 200 with data, with no cookie or Authorization header sent.' };
  }
  return { cmd: '', expect: 'DevTools > Network > reload > select the request > Headers tab.' };
}

export function buildReport(findings, meta) {
  for (const f of findings) if (f.status !== 'pass') f.repro = reproFor(f, meta.origin);
  const loss = findings.reduce((n, f) => n + (f.status === 'fail' ? f.points : 0), 0);
  let score = Math.max(0, 100 - loss);
  let cap = null;
  const has = (s) => findings.some((f) => f.status === 'fail' && f.sev === s);
  if (has('critical') && score > 40) { score = 40; cap = 'A critical finding caps the score at 40.'; }
  else if (has('high') && score > 70) { score = 70; cap = 'A high severity finding caps the score at 70.'; }

  const categories = CATEGORIES.map((c) => {
    const items = findings.filter((f) => f.cat === c.id);
    return {
      ...c,
      loss: items.reduce((n, f) => n + (f.status === 'fail' ? f.points : 0), 0),
      fails: items.filter((f) => f.status === 'fail').length,
      passes: items.filter((f) => f.status === 'pass').length
    };
  });
  return { ...meta, score, label: labelFor(score), cap, loss, categories, findings };
}
