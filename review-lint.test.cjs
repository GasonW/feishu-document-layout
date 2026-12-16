const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const SOURCE_FILES = [
  'layout.js', 'images.js', 'metadata.js', 'editor.js', 'callouts.js',
  'image-view.js', 'table-widths.js', 'html-embeds.js', 'plugin.js',
];

const FORBIDDEN_JS_PATTERNS = [
  {name: 'runtime script element creation', regex: /createElement\s*\(\s*['"`]script['"`]\s*\)/i},
  {name: 'raw script tag injection', regex: /<script\b/i},
  {name: 'unsafe iframe allow-same-origin', regex: /allow-same-origin/i},
  {name: 'innerHTML assignment', regex: /\.innerHTML\s*=/},
  {name: 'insertAdjacentHTML call', regex: /\.insertAdjacentHTML\s*\(/},
  {name: 'document.write call', regex: /document\.write\s*\(/},
  {name: 'eval call', regex: /\beval\s*\(/},
  {name: 'Function constructor', regex: /\bnew\s+Function\s*\(/},
  {name: 'undeclared network request', regex: /\b(?:fetch|XMLHttpRequest)\b/},
  {name: 'hardcoded .obsidian path', regex: /['"`][^'"`]*\.obsidian(?:\/|['"`])/},
];

function checkJsContent(label, content) {
  for (const rule of FORBIDDEN_JS_PATTERNS) {
    assert.ok(!rule.regex.test(content), `${label} violates Obsidian review rule: ${rule.name}`);
  }
}

function findDuplicateCssProperties(css) {
  const cleaned = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const duplicates = [];
  const blockRegex = /([^{}]+)\{([^{}]*)\}/g;
  for (const match of cleaned.matchAll(blockRegex)) {
    const selector = match[1].trim();
    const body = match[2];
    const seen = new Set();
    for (const decl of body.split(';')) {
      const idx = decl.indexOf(':');
      if (idx < 0) continue;
      const prop = decl.slice(0, idx).trim().toLowerCase();
      if (!prop) continue;
      if (seen.has(prop)) duplicates.push(`${selector} -> duplicate "${prop}"`);
      seen.add(prop);
    }
  }
  return duplicates;
}

test('source JS files satisfy Obsidian community plugin security rules', () => {
  for (const file of SOURCE_FILES) {
    checkJsContent(file, fs.readFileSync(file, 'utf8'));
  }
});

test('styles.css avoids :has(), duplicate properties, and excessive !important', () => {
  const css = fs.readFileSync('styles.css', 'utf8');
  assert.ok(!/:has\s*\(/.test(css), 'styles.css must not use :has()');
  assert.deepEqual(findDuplicateCssProperties(css), [], 'styles.css must not have duplicate properties in a block');
  const importantCount = (css.match(/!important/g) || []).length;
  // Only the 6 CodeMirror inline-style overrides (list/quote/callout indent & padding-inline-start) use !important.
  assert.ok(importantCount <= 6, `expected <= 6 !important declarations, found ${importantCount}`);
});

test('manifest.json, package.json, and versions.json are valid and synchronized', () => {
  const manifest = JSON.parse(fs.readFileSync('manifest.json', 'utf8'));
  const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
  const versions = JSON.parse(fs.readFileSync('versions.json', 'utf8'));

  assert.match(manifest.id, /^[a-z0-9-]+$/);
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
  assert.equal(manifest.version, pkg.version);
  assert.equal(versions[manifest.version], manifest.minAppVersion);
  assert.ok(manifest.description.length > 0 && manifest.description.length <= 250);
  assert.ok(!/\bobsidian\b/i.test(manifest.description), 'manifest description should not mention Obsidian');
  assert.ok(!/\bplugin\b/i.test(manifest.description), 'manifest description should not mention plugin');
  assert.equal(typeof manifest.isDesktopOnly, 'boolean');
});

test('built dist artifacts satisfy Obsidian review rules when CHECK_DIST=1', () => {
  if (process.env.CHECK_DIST !== '1') return;

  const mainJs = fs.readFileSync('dist/main.js', 'utf8');
  checkJsContent('dist/main.js', mainJs);

  const distCss = fs.readFileSync('dist/styles.css', 'utf8');
  assert.equal(distCss, fs.readFileSync('styles.css', 'utf8'));

  const distManifest = fs.readFileSync('dist/manifest.json', 'utf8');
  assert.equal(distManifest, fs.readFileSync('manifest.json', 'utf8'));
});
