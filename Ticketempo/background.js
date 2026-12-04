const MODELS = ['gemini-3.5-flash-lite', 'gemini-flash-latest'];
const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

// The packaged .env file wins; a key saved by an older version of the panel is the fallback.
async function loadKey() {
  try {
    const text = await (await fetch(chrome.runtime.getURL('.env'))).text();
    const m = text.match(/^[ \t]*GEMINI_API_KEY[ \t]*=[ \t]*["']?([^\s"']+)/m);
    if (m) return { key: m[1], source: '.env file' };
  } catch {}
  const { geminiKey } = await chrome.storage.local.get('geminiKey');
  return geminiKey ? { key: geminiKey, source: 'saved in the panel' } : { key: '', source: '' };
}

async function callGemini(key, prompt) {
  let lastError = 'Unknown error';
  for (const model of MODELS) {
    const res = await fetch(`${GEMINI_BASE}/${model}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0.4 },
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) return { text: data.candidates?.[0]?.content?.parts?.[0]?.text || '', model };
    const message = data.error?.message || res.statusText;
    // A busy-model error is more useful than a later "model not found" one.
    if (res.status !== 404 || lastError === 'Unknown error') lastError = message;
    if (res.status !== 404 && res.status !== 503) break;
  }
  return { error: lastError };
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.type !== 'gemini') return;
  (async () => {
    const { key, source } = await loadKey();
    if (!key) return sendResponse({ error: 'No API key found. Add GEMINI_API_KEY to the .env file.' });
    try {
      sendResponse({ ...(await callGemini(key, msg.prompt)), source });
    } catch (e) {
      sendResponse({ error: String(e) });
    }
  })();
  return true;
});
