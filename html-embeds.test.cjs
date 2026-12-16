const {test} = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');

const path = require('node:path').posix;
const src = ['images.js', 'image-view.js', 'html-embeds.js']
  .map(file => fs.readFileSync(file, 'utf8')).join('\n');
class TFile {
  constructor(path) {
    this.path = path;
    this.extension = path.split('.').at(-1);
  }
}
const defaults = {
  FileView: class {}, Modal: class {}, WidgetType: class {}, TFile,
  Platform: {isDesktopApp: false},
  normalizePath: path.normalize,
};
const load = (globals = {}, expression = 'HtmlEmbeds') => vm.runInNewContext(
  src + '\n' + expression, {...defaults, ...globals},
);

test('srcdoc sets the CSP first and syncs theme without injecting runtime scripts', () => {
  const head = [];
  const created = [];
  const makeDoc = hasScript => ({
    documentElement: {dataset: {}, outerHTML: '<html></html>'},
    createElement: tag => {
      created.push(tag);
      return {tag};
    },
    querySelector: selector => (selector === 'script' && hasScript ? {tag: 'script'} : null),
    head: {prepend: el => head.unshift(el)},
  });
  const HtmlEmbeds = load({DOMParser: class {
    parseFromString(source) { return makeDoc(source.includes('<script')); }
  }});
  const plugin = new HtmlEmbeds({});
  plugin.theme = () => 'dark';
  const entry = {frame: {}};
  plugin.render(entry, '<h1>测试</h1>');
  assert.equal(head[0].httpEquiv, 'Content-Security-Policy');
  assert.equal(head[0].content,
    "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: blob:; font-src data:;");
  assert.match(head[1].textContent, /height:auto!important/);
  assert.ok(!created.includes('script'), 'must never create script elements at runtime');
  assert.equal(entry.renderedTheme, 'dark');
  assert.equal(entry.hasScripts, false);

  const scriptedEntry = {frame: {}};
  plugin.render(scriptedEntry, '<script>1</script>');
  assert.equal(scriptedEntry.hasScripts, true);
  assert.ok(!created.includes('script'), 'must never create script elements even for scripted HTML');
});

test('theme observer re-renders static HTML and posts theme messages to scripted HTML', () => {
  let observeCallback;
  const posted = [];
  const rendered = [];
  const pluginMock = {
    app: {vault: {on: () => ({})}, workspace: {iterateAllLeaves() {}}},
    registerView() {},
    registerExtensions() {},
    registerEditorExtension() {},
    registerMarkdownPostProcessor() {},
    registerMarkdownCodeBlockProcessor() {},
    registerEvent() {},
    registerDomEvent() {},
    register() {},
  };
  let dark = false;
  const HtmlEmbeds = load({
    Prec: {highest: x => x},
    StateField: {define: x => x},
    MutationObserver: class {
      constructor(cb) { observeCallback = cb; }
      observe() {}
      disconnect() {}
    },
    document: {body: {classList: {contains: cls => cls === 'theme-dark' && dark}}},
    window: {},
  });
  const embeds = new HtmlEmbeds(pluginMock);
  embeds.load();
  embeds.render = (entry, source) => {
    entry.renderedTheme = embeds.theme();
    rendered.push([entry.title, entry.renderedTheme, source]);
  };
  const staticEntry = {
    title: 'static.html', source: '<p>hi</p>', renderedTheme: 'light', hasScripts: false,
    frame: {contentWindow: {postMessage: msg => posted.push(['static', msg])}},
  };
  const scriptedEntry = {
    title: 'dash.html', source: '<script>1</script>', renderedTheme: 'light', hasScripts: true,
    frame: {contentWindow: {postMessage: msg => posted.push(['scripted', msg])}},
  };
  embeds.entries.add(staticEntry);
  embeds.entries.add(scriptedEntry);

  observeCallback();
  assert.deepEqual(rendered, []);
  assert.deepEqual(posted, []);

  dark = true;
  observeCallback();
  assert.deepEqual(rendered, [['static.html', 'dark', '<p>hi</p>']]);
  assert.deepEqual(posted.map(([kind, msg]) => [kind, msg.theme]), [['scripted', 'dark']]);
});

test('HTML resolves relative and vault-root paths with or without indexed files', async () => {
  const resolve = load({}, 'resolveHtmlPath');
  const indexed = new TFile('理财/图表/另一个.htm');
  const visited = [];
  const app = {
    vault: {
      getAbstractFileByPath: p => p === indexed.path ? indexed : null,
      adapter: {exists: async p => {
        visited.push(p);
        return p === '理财/财务 看板.html';
      }},
    },
  };
  for (const link of ['../财务%20看板.html#holdings', '理财/财务 看板.html', '/理财/财务 看板.html']) {
    const result = await resolve(app, link, '理财/图表/汇总.md');
    assert.equal(result.path, '理财/财务 看板.html');
    assert.equal(result.file, null);
  }
  assert.equal((await resolve(app, '另一个.htm', '理财/图表/汇总.md')).file, indexed);
  const count = visited.length;
  for (const link of ['https://example.com/dashboard.html', '//example.com/dashboard.html',
    'file%3A/secret.html', '../../../secret.html', 'photo.png']) {
    assert.equal(await resolve(app, link, '理财/图表/汇总.md'), null);
  }
  assert.equal(visited.length, count);
});

test('Live Preview replaces standalone HTML embeds outside the selected lines', () => {
  const live = Symbol('live'), info = Symbol('info');
  const extension = load({
    editorLivePreviewField: live,
    editorInfoField: info,
    Decoration: {
      none: [],
      replace: options => ({range: (from, to) => ({...options, from, to})}),
      set: ranges => ranges,
    },
    StateField: {define: spec => spec},
  }, 'htmlEditorExtension')({});
  const markdown = [
    '---', '![[frontmatter.html]]', '---', '标题', '![看板](财务.html)',
    '![[子目录/周度.htm|周度]]', '![独立图片](普通.png)', '[链接](keep.html)',
    '文字 ![[inline.html]]', '```md', '![[code.html]]', '```', '    ![[indented.html]]',
  ].join('\n');
  const make = (livePreview, head) => ({
    doc: {toString: () => markdown},
    field: key => key === live ? livePreview : {file: {path: '报告.md'}},
    selection: {ranges: [{from: head, to: head}]},
  });
  const previous = make(true, 0);
  const original = extension.create(previous);
  const targets = ranges => Array.from(ranges, item => item.widget.target);
  assert.deepEqual(targets(original), ['财务.html', '子目录/周度.htm']);
  assert.ok(original.every(item => item.block));
  const state = make(true, markdown.indexOf('![看板]'));
  assert.deepEqual(targets(extension.update(original, {startState: previous, state, selection: true})), ['子目录/周度.htm']);
  assert.equal(extension.create(make(false, 0)).length, 0);
});

function element(tag) {
  return {
    tag, children: [], attributes: {}, style: {}, ownerDocument: {createElement: element},
    classList: {add() {}},
    append(...children) {this.children.push(...children);},
    replaceChildren() {this.children = [];},
    setAttribute(name, value) {this.attributes[name] = value;},
    addEventListener(type, callback) {this[type] = callback;},
  };
}

test('Reading View renders Obsidian HTML embed fallbacks and preserves ordinary links', () => {
  const HtmlEmbeds = load();
  const embeds = new HtmlEmbeds({});
  const loaded = [];
  embeds.loadTarget = (_entry, link) => loaded.push(link);
  embeds.registerReadingEntry = () => {};

  const paragraph = element('p');
  const preview = element('div');
  const fragment = {...element('fragment')};
  paragraph.parentElement = preview;
  fragment.ownerDocument = paragraph.ownerDocument;
  paragraph.ownerDocument.createDocumentFragment = () => fragment;
  paragraph.matches = selector => selector === 'p';
  paragraph.querySelectorAll = selector => selector.includes('a[href]') ? [{parentElement: paragraph}] : [];
  paragraph.closest = () => null;
  paragraph.replaceWith = node => { preview.append(node); };
  const context = source => ({
    sourcePath: '总览.md',
    getSectionInfo: () => ({text: source, lineStart: 0, lineEnd: 0}),
  });

  embeds.reading(paragraph, context('[打开 HTML 看板](财务.html)'));
  assert.equal(preview.children.length, 0);
  embeds.reading(paragraph, context('![嵌入财务看板](财务.html)'));
  assert.deepEqual(loaded, ['财务.html']);
  assert.deepEqual(preview.children, [fragment]);
});

test('HTML card renders a sandboxed iframe above its file bar and clamps measured height', () => {
  const HtmlEmbeds = load({Platform: {isDesktopApp: true}});
  const embeds = new HtmlEmbeds({});
  embeds.render = () => {};
  const host = element('div');
  const entry = embeds.placeholder(host, '看板.html');
  entry.path = '理财/看板.html';
  embeds.mount(entry, '<h1>看板</h1>', '看板.html');
  const [frame, bar] = host.children;
  assert.equal(frame.tag, 'iframe');
  assert.equal(frame.attributes.sandbox, 'allow-scripts');
  assert.equal(bar.className, 'feishu-html-toolbar');
  const [label, actions] = bar.children;
  assert.deepEqual(label.children.map(node => node.textContent), ['</>', '看板.html']);
  assert.deepEqual(actions.children.map(node => node.textContent), ['展开全高', '全屏查看', '浏览器打开']);
  entry.height = 300;
  embeds.resize(entry);
  assert.equal(frame.style.height, '300px');
  assert.equal(entry.toggle.hidden, true);
  entry.height = 900;
  embeds.resize(entry);
  assert.equal(frame.style.height, '640px');
  assert.equal(entry.toggle.hidden, false);
  entry.toggle.click({preventDefault() {}, stopPropagation() {}});
  assert.equal(frame.style.height, '900px');
  assert.equal(entry.toggle.textContent, '收起');
  entry.toggle.click({preventDefault() {}, stopPropagation() {}});
  assert.equal(frame.style.height, '640px');
});

test('HTML reads directly via the adapter and ignores a stale file read after a newer refresh', async () => {
  let release;
  const path = '目录/看板.html';
  const reads = [];
  const vault = {
    getAbstractFileByPath: () => null,
    adapter: {exists: async () => true, read: path => {
      reads.push(path);
      return new Promise(resolve => {release = resolve;});
    }},
    read: async () => 'newer',
  };
  const HtmlEmbeds = load();
  const embeds = new HtmlEmbeds({app: {vault}});
  const entry = embeds.placeholder(element('div'), path);
  const seen = [];
  embeds.mount = (_entry, source) => seen.push(source);
  const loading = embeds.loadTarget(entry, '看板.html', '目录/总览.md');
  await new Promise(setImmediate);
  assert.deepEqual(reads, [path]);
  entry.file = new TFile(path);
  await embeds.refresh(entry);
  release('older');
  await loading;
  assert.deepEqual(seen, ['newer']);
});

test('external open falls back on mobile and catches rejected shell calls', async () => {
  const notices = [];
  const adapter = {getFullPath: path => '/test/' + path};
  const file = {path: '看板.html'};
  const Notice = class {constructor(message) {notices.push(message);}};
  const Mobile = load({Notice});
  await new Mobile({app: {vault: {adapter}}}).openExternal(file);
  const url = require('node:url');
  const opened = [];
  const Desktop = load({Notice, Platform: {isDesktopApp: true}, require: name => name === 'url' ? url : {
    shell: {openExternal: async link => {opened.push(link);throw Error('unavailable');}},
  }});
  await new Desktop({app: {vault: {adapter}}}).openExternal(file);
  assert.deepEqual(opened, [url.pathToFileURL('/test/看板.html').href]);
  assert.equal(notices.length, 2);
});

test('canceling a drag restores its original dimensions without persisting', () => {
  const moduleMock = {exports: null};
  const removed = [];
  vm.runInNewContext(fs.readFileSync('plugin.js', 'utf8'), {
    module: moduleMock,
    Plugin: class {},
    PluginSettingTab: class {},
    document: {body: {classList: {remove: value => removed.push(value)}}},
  });
  const plugin = new moduleMock.exports();
  const widths = [120, 180];
  const table = {};
  plugin.persist = () => assert.fail('cancel must not persist');
  plugin.setWidths = (element, pixels) => {
    assert.equal(element, table);
    assert.equal(pixels, widths);
  };
  plugin.drag = {table, pixels: widths, sized: true, widths: [140, 180]};
  plugin.cancelDrag();
  assert.equal(plugin.drag, null);
  assert.deepEqual(removed, ['feishu-column-resizing']);
  let cleared;
  plugin.clearWidth = element => {cleared = element;};
  plugin.drag = {table, pixels: widths, sized: false};
  plugin.cancelDrag();
  assert.equal(cleared, table);
});
