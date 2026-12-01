'use strict';
// Builds ONE self-contained HTML file from public/ (styles, scripts and all).
//   node scripts/build-single.js                       -> dist/treat.html in DEMO mode (works by itself, data stays in the browser)
//   node scripts/build-single.js --api https://your-api.example.com/api/v1
//                                                      -> dist/treat.html that talks to your real server (set CORS_ORIGIN on the server)
const fs = require('fs'), path = require('path');
const pub = path.join(__dirname, '..', 'public');
const i = process.argv.indexOf('--api');
const api = i > 0 ? process.argv[i + 1] : 'demo';
let html = fs.readFileSync(path.join(pub, 'index.html'), 'utf8');
const file = (n) => fs.readFileSync(path.join(pub, n), 'utf8').replace(/<\/script/gi, '<\\/script');
const tag = (code) => `<script>\n${code}\n</script>`;
html = html.replace('<script src="config.js"></script>', tag(`// Where the app gets its data: "demo" (built-in practice server) or the address of your Treat API.\nwindow.TREAT_API = ${JSON.stringify(api)};`));
html = html.replace('<script src="api.js"></script>', api === 'demo' ? tag(file('demo.js')) + '\n' + tag(file('api.js')) : tag(file('api.js')));
html = html.replace('<script src="app.js"></script>', tag(file('app.js')));
if (/src="(config|api|app|demo)\.js"/.test(html)) throw new Error('a script was not inlined');
fs.mkdirSync(path.join(__dirname, '..', 'dist'), { recursive: true });
if (process.argv.includes('--artifact')) { // a page body only (no <html>/<head>/<body>), for hosts that add their own page skeleton
  const head = html.match(/<head>([\s\S]*?)<\/head>/)[1].replace(/<meta charset[^>]*>/i, '').replace(/<meta name="viewport"[^>]*>/i, '');
  const body = html.match(/<body>([\s\S]*?)<\/body>/)[1];
  const frag = (head + '\n' + body).trim() + '\n';
  const o = path.join(__dirname, '..', 'dist', 'treat-artifact.html'); fs.writeFileSync(o, frag); console.log('wrote', o, Math.round(frag.length / 1024) + ' KB'); process.exit(0);
}
const out = path.join(__dirname, '..', 'dist', 'treat.html');
fs.writeFileSync(out, html);
console.log('wrote', out, Math.round(html.length / 1024) + ' KB', api === 'demo' ? '(demo mode)' : '(API ' + api + ')');
