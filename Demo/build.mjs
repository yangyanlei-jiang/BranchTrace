// From the repository root: node Demo/build.mjs <new-output-directory>
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { strict as assert } from 'node:assert';

const out = process.argv[2];
assert(out, 'Provide a new directory for the demo');
const web = new URL('../Web/', import.meta.url);
const read = url => readFileSync(url, 'utf8');

// Analyze only the bundled example, using the same module order as the desktop worker.
// The published site needs neither repository access nor a backend.
for (const file of ['analyzer', 'changes', 'constant-declarations', 'constant-imports', 'constants', 'example']) {
  await import(new URL(file + '.js', web));
}
for (const name of readdirSync(new URL('plugins/', web)).sort()) {
  if (name.endsWith('.js')) await import(new URL('plugins/' + name, web));
}
const snapshot = exampleSnapshot();
const graph = analyzeTrace(snapshot);
const steps = ['create', 'discount', 'reserve'];
const route = graph.nodes.find(n => n.route === 'POST /api/orders');
assert(route && graph.entries.includes(route.id), 'Missing order endpoint');
assert.deepEqual(graph.warnings, []);
const ids = steps.map(name => {
  const matches = graph.nodes.filter(n => n.name === name && n.changed);
  assert.equal(matches.length, 1, 'Expected one changed method named ' + name);
  return matches[0].id;
});
for (const id of ids.slice(1)) {
  assert(graph.edges.some(e => e.from === ids[0] && e.to === id), 'Missing order call');
}
const info = read(new URL('../Resources/Info.plist', import.meta.url));
const version = info.match(/<key>CFBundleShortVersionString<\/key>\s*<string>([\d.]+)<\/string>/)?.[1];
assert(version, 'Missing desktop version');
const demo = {graph, ids, route:route.id, plugins:BranchTrace.plugins(), version};

// Reuse the app's markup and scripts. Never publish a checkout or the desktop bundles.
const html = read(new URL('index.html', web));
assert(html.includes('</head>') && html.includes('</body>') && html.includes('src="app.js"'));
mkdirSync(out);
for (const [,name] of html.matchAll(/(?:src|href)="([\w.-]+\.(?:css|js))"/g)) {
  copyFileSync(new URL(name, web), join(out, name));
}
copyFileSync(new URL('../LICENSE', import.meta.url), join(out, 'LICENSE.txt'));
for (const file of ['demo.css', 'favicon.png']) {
  copyFileSync(new URL(file, import.meta.url), join(out, file));
}
copyFileSync(new URL('../docs/preview.png', import.meta.url), join(out, 'preview.png'));
const script = read(new URL('demo.js', import.meta.url));
writeFileSync(join(out, 'demo.js'), script + '\nstartDemo(' + JSON.stringify(demo) + ');\n');
writeFileSync(join(out, 'index.html'), html
  .replace('<title>BranchTrace</title>', '<title>BranchTrace · Review Git changes along the call graph</title>')
  .replace('</head>', `<meta name="description" content="Follow an order from API to checkout, compare Git changes and toggle sample Codex notes beside the code. Try BranchTrace for macOS and Windows in your browser.">
<meta property="og:title" content="BranchTrace · Review Git changes along the call graph">
<meta property="og:description" content="Try a read-only order review with a call graph, file diffs and sample Codex notes beside the code.">
<meta property="og:image" content="https://yangyanlei-jiang.github.io/BranchTrace/preview.png">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="favicon.png" type="image/png" sizes="96x96">
<link rel="stylesheet" href="demo.css">
</head>`)
  .replace('<body>', `<body>
<noscript>
  <p class="notice">Enable JavaScript to try BranchTrace, or <a href="https://github.com/yangyanlei-jiang/BranchTrace#readme">see the preview on GitHub</a>.</p>
  <p class="notice" lang="zh-CN">请启用 JavaScript 体验 BranchTrace，或<a href="https://github.com/yangyanlei-jiang/BranchTrace/blob/main/README.zh-CN.md">在 GitHub 查看预览图</a>。</p>
</noscript>`)
  .replace('</body>', '<script src="demo.js"></script>\n</body>'));
