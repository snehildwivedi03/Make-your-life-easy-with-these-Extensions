// Usage: node test-key.js  (reads GEMINI_API_KEY from .env in this folder)
const fs = require('fs');
const path = require('path');

const MODELS = ['gemini-3.5-flash-lite', 'gemini-flash-latest', 'gemini-2.5-flash'];

function readKey() {
  const file = path.join(__dirname, '.env');
  if (!fs.existsSync(file)) return '';
  const m = fs.readFileSync(file, 'utf8').match(/^[ \t]*GEMINI_API_KEY[ \t]*=[ \t]*["']?([^\s"']+)/m);
  return m ? m[1] : '';
}

(async () => {
  const key = readKey();
  if (!key) {
    console.error('No key found. Put GEMINI_API_KEY=your_key in .env and run again.');
    process.exit(1);
  }
  for (const model of MODELS) {
    const started = Date.now();
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ contents: [{ parts: [{ text: 'Reply with the single word OK.' }] }] }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      const reply = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      console.log(`Key works. Model: ${model}. Reply: "${reply}". ${Date.now() - started} ms.`);
      return;
    }
    console.error(`${model} -> ${res.status} ${data.error?.message || res.statusText}`);
    process.exitCode = 1;
    if (res.status !== 404 && res.status !== 503) return;
  }
})();
