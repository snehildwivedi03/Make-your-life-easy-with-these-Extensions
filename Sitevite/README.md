# sitevite

Chrome extension that runs a security health check on the site in the current tab and gives it a score out of 100. It also produces a blog-style report you can hand to a client.

Built for sites you own or are authorised to test (for example a Netlify deployment). It makes only read-only GET requests and never tries to exploit anything.

## Install

1. Open `chrome://extensions` and turn on Developer mode.
2. Choose Load unpacked and select this folder.
3. Open your site, click the sitevite icon, then Run scan. Approve the permission prompt for that site.

The scan reloads the tab, records its network traffic, and takes a few seconds.

## What it checks

| Category | Checks |
|---|---|
| Transport | HTTPS, HTTP to HTTPS redirect, HSTS |
| Security headers | CSP, clickjacking protection, nosniff, Referrer-Policy, Permissions-Policy, server version disclosure, CORS |
| Cookies and storage | Secure, HttpOnly and SameSite flags, session cookies readable from JavaScript, tokens in localStorage |
| Exposed files | `.env`, `.git`, private keys, SQL dumps, `.npmrc`, archives, `netlify.toml`, lock files, source maps, open Netlify Identity signup, `security.txt` |
| Page content | Mixed content, password forms over HTTP, third-party scripts without Subresource Integrity, secrets in page and script source |
| Network requests | Replays the page's own API calls without credentials to see which are open (200) and which are protected (401/403), and flags sensitive-looking fields |

File probes compare each response with a random missing path and validate the content, so single-page-app catch-all routes do not cause false positives.

## Scoring

The score starts at 100. Each issue removes points: critical 30, high 15, medium 7, low 2. A critical issue caps the score at 40 and a high issue caps it at 70.

| Score | Rating |
|---|---|
| 90 and above | Strong |
| 75 to 89 | Good |
| 50 to 74 | Needs work |
| Below 50 | Poor |

## Reports

- **Popup:** score, a "Why this score" list, per-category breakdown, and every issue with a fix and a command to reproduce it (`curl.exe` or a DevTools Console snippet).
- **Open client report:** a full-page, blog-style report with a headline, summary, what is going right, what went wrong, a ready-to-paste `netlify.toml` headers block, and the method. Use Save as PDF to share it.
- **Copy report:** plain-text version including reproduce commands.

## AI summary

The report page asks the free [Pollinations](https://pollinations.ai) text API to write the headline and plain-English explanations. No API key is needed.

- Only the score, issue titles with severities, and passed-check titles are sent. No domain, URLs, header values or secret samples.
- Free limits apply (about 100 replies a day per IP, one request every 45 seconds). The result is cached per scan.
- If the AI is unavailable, the page shows an automatic summary. The findings always come from the scan, never from the AI.

## Permissions

| Permission | Why |
|---|---|
| `activeTab`, `scripting` | Inspect the open page's DOM |
| `webRequest` | Record response headers and requests during the scan |
| `storage` | Save the last report per site |
| Optional host access | Requested per site when you click Run scan |
| `text.pollinations.ai` | Generate the AI summary |

## Files

| File | Purpose |
|---|---|
| `manifest.json` | Manifest V3 config |
| `background.js` | Network capture, probes and scan orchestration |
| `checks.js` | Analysis, scoring and reproduce commands |
| `popup.html/css/js` | Popup UI |
| `report.html/css/js` | Client report page and AI summary |

## Limits

- It cannot read TLS certificate details; the extension API does not expose them.
- It is an automated, non-intrusive check, not a full penetration test.
- Windows commands use `curl.exe`; on macOS or Linux use `curl`.
