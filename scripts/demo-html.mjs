// Lager én selvstendig HTML-fil av webversjonen (demo): node scripts/demo-html.mjs
import fs from 'node:fs';
const html = fs.readFileSync('app/dist/index.html', 'utf8');
const src = html.match(/<script src="([^"]+)" defer><\/script>/)[1];
const js = fs.readFileSync('app/dist' + src, 'utf8').replace(/<\/script/gi, '<\\/script');
const out = html.replace(/<link rel="icon"[^>]*>/, '').replace(/<script src="[^"]+" defer><\/script>/, '')
  .replace('<title>Cube</title>', '<title>Cube demo</title>\n    <meta name="claude:search" content="Demo of a smart heating app called Cube: rooms with thermostats, adding a hub, and an admin overview. Dark mobile layout. Nothing is saved.">').replace('lang="en"', 'lang="nb"')
  .replace('html,\n      body {\n        height: 100%;', 'html,\n      body {\n        background: #0a0d0c;\n        height: 100%;')
  .replace('</body>', () => `<script>${js}</script></body>`);
fs.mkdirSync('dist', { recursive: true }); fs.writeFileSync('dist/cube-demo.html', out);
console.log('dist/cube-demo.html', out.length);
