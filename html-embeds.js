const HTML_VIEW_TYPE = 'feishu-html-view';
const HTML_EMBED_HEIGHT = 640;

function htmlTarget(rawTarget) {
  let target = rawTarget.trim().split(/[?#]/, 1)[0];
  try { target = decodeURIComponent(target); } catch { return null; }
  if (!/\.html?$/i.test(target) || /^(?:[\w+.-]+:|\/\/)/.test(target) || /[\\\x00-\x1f]/.test(target)) return null;
  return target;
}

async function resolveHtmlPath(app, rawTarget, sourcePath) {
  const target = htmlTarget(rawTarget);
  if (!target) return null;
  const directory = sourcePath.split('/').slice(0, -1).join('/');
  const relative = directory ? directory + '/' + target : target;
  const candidates = target.startsWith('/') ? [target.slice(1)]
    : target.startsWith('./') || target.startsWith('../') ? [relative] : [relative, target];
  const seen = new Set();
  for (const candidate of candidates) {
    const parts = [];
    let outside = false;
    for (const part of candidate.split('/')) {
      if (part === '..') {
        if (!parts.length) { outside = true; break; }
        parts.pop();
      } else if (part && part !== '.') parts.push(part);
    }
    if (outside) continue;
    const resolved = normalizePath(parts.join('/'));
    if (seen.has(resolved)) continue;
    seen.add(resolved);
    const file = app.vault.getAbstractFileByPath(resolved);
    if (file instanceof TFile) return {path: resolved, file};
    if (await app.vault.adapter.exists(resolved)) return {path: resolved, file: null};
  }
  // Indexed files can also be linked by basename from another directory.
  if (target.includes('/')) return null;
  const file = app.metadataCache?.getFirstLinkpathDest(target, sourcePath);
  return file instanceof TFile && /^html?$/i.test(file.extension) ? {path: file.path, file} : null;
}

class HtmlEmbedWidget extends WidgetType {
  constructor(embeds, target, path) {
    super();
    this.embeds = embeds;
    this.target = target;
    this.path = path;
  }
  eq(other) { return this.target === other.target && this.path === other.path; }
  toDOM(view) {
    const host = view.dom.ownerDocument.createElement('div');
    this.entry = this.embeds.placeholder(host, this.target, () => view.requestMeasure());
    void this.embeds.loadTarget(this.entry, this.target, this.path);
    return host;
  }
  destroy() { this.embeds.unmount(this.entry); }
  ignoreEvent() { return true; }
}

function htmlEditorExtension(embeds) {
  const build = state => {
    const path = state.field(editorInfoField, false)?.file?.path;
    if (!state.field(editorLivePreviewField, false) || !path) return Decoration.none;
    const ranges = [];
    for (const row of imageRows(state.doc.toString(), true)) {
      const target = row.images[0].target;
      if (!htmlTarget(target) || state.selection.ranges.some(r => r.from <= row.to && r.to >= row.from)) continue;
      const widget = new HtmlEmbedWidget(embeds, target, path);
      ranges.push(Decoration.replace({widget, block: true}).range(row.from, row.to));
    }
    return Decoration.set(ranges, true);
  };
  return StateField.define({
    create: build,
    update(value, tr) {
      return tr.docChanged || tr.selection ||
        tr.startState.field(editorLivePreviewField, false) !== tr.state.field(editorLivePreviewField, false) ||
        tr.startState.field(editorInfoField, false)?.file?.path !== tr.state.field(editorInfoField, false)?.file?.path
        ? build(tr.state) : value;
    },
    provide: field => EditorView.decorations.from(field),
  });
}

class FeishuHtmlFileView extends FileView {
  constructor(leaf, embeds) {
    super(leaf);
    this.embeds = embeds;
    this.allowNoFile = false;
  }
  getDisplayText() { return this.file?.name ?? 'HTML'; }
  getViewType() { return HTML_VIEW_TYPE; }
  getIcon() { return 'file-code'; }
  canAcceptExtension(extension) { return /^html?$/i.test(extension); }
  async onLoadFile(file) {
    this.embeds.unmount(this.entry);
    this.contentEl.classList.add('feishu-html-page');
    this.entry = this.embeds.placeholder(this.contentEl, file.name, undefined, true);
    this.entry.file = file;
    this.entry.path = file.path;
    await this.embeds.refresh(this.entry);
  }
  async onUnloadFile() {
    this.embeds.unmount(this.entry);
    this.contentEl.replaceChildren();
  }
}

class FeishuHtmlModal extends Modal {
  constructor(embeds, entry) {
    super(embeds.plugin.app);
    this.embeds = embeds;
    this.original = entry;
  }
  onOpen() {
    this.modalEl.classList.add('feishu-html-modal');
    this.setTitle(this.original.title);
    this.contentEl.classList.add('feishu-html-page');
    this.entry = this.embeds.placeholder(this.contentEl, this.original.title, undefined, true);
    this.entry.path = this.original.path;
    this.entry.file = this.original.file;
    this.embeds.mount(this.entry, this.original.source, this.original.title);
  }
  onClose() {
    this.original.modal = null;
    this.embeds.unmount(this.entry);
    this.contentEl.replaceChildren();
  }
}

class HtmlEmbeds {
  constructor(plugin) {
    this.plugin = plugin;
    this.entries = new Set();
  }
  load() {
    const p = this.plugin;
    p.registerView(HTML_VIEW_TYPE, leaf => new FeishuHtmlFileView(leaf, this));
    for (const extension of ['html', 'htm']) {
      try { p.registerExtensions([extension], HTML_VIEW_TYPE); } catch { /* Already registered by another plugin. */ }
    }
    p.registerEditorExtension(Prec.highest(htmlEditorExtension(this)));
    p.registerMarkdownPostProcessor((el, ctx) => { this.reading(el, ctx); this.wrapTables(el); });
    p.registerMarkdownCodeBlockProcessor('html-render', (source, el, ctx) => {
      const entry = this.placeholder(el, 'HTML');
      this.registerReadingEntry(ctx, entry);
      this.mount(entry, source, 'HTML');
    });
    p.registerEvent(p.app.vault.on('modify', file => {
      for (const entry of this.entries) {
        if (entry.path !== file.path) continue;
        entry.file = file;
        void this.refresh(entry);
      }
    }));
    const theme = new MutationObserver(() => {
      for (const entry of this.entries) entry.frame?.contentWindow?.postMessage({theme: this.theme()}, '*');
    });
    theme.observe(document.body, {attributes: true, attributeFilter: ['class']});
    p.registerDomEvent(window, 'message', event => {
      if (event.data?.type !== 'feishu-html-embed-resize') return;
      const height = event.data.height;
      if (!Number.isFinite(height) || height <= 0) return;
      for (const entry of this.entries) {
        if (!entry.full && event.source === entry.frame?.contentWindow) {
          entry.height = Math.min(100000, Math.ceil(height));
          this.resize(entry);
        }
      }
    });
    p.register(() => {
      theme.disconnect();
      for (const entry of this.entries) {
        entry.host.replaceChildren();
        this.unmount(entry);
      }
      p.app.workspace.iterateAllLeaves(leaf => {
        if (leaf.view instanceof MarkdownView) leaf.view.previewMode.rerender(true);
      });
    });
  }
  theme() { return document.body.classList.contains('theme-dark') ? 'dark' : 'light'; }
  wrapTables(el) {
    for (const table of el.querySelectorAll('table')) {
      if (table.closest('.el-table,.table-wrapper,.feishu-table-scroll')) continue;
      const wrap = table.ownerDocument.createElement('div');
      wrap.className = 'feishu-table-scroll';
      table.replaceWith(wrap);
      wrap.append(table);
    }
  }
  registerReadingEntry(ctx, entry) {
    const child = new MarkdownRenderChild(entry.host);
    child.register(() => this.unmount(entry));
    ctx.addChild(child);
  }
  reading(el, ctx) {
    const doc = el.ownerDocument;
    const embedSelector = 'img[src], .internal-embed[src]';
    const replaced = new Set();
    const replace = (node, targets) => {
      const fragment = doc.createDocumentFragment();
      for (const target of targets) {
        const host = doc.createElement('div');
        const entry = this.placeholder(host, target);
        this.registerReadingEntry(ctx, entry);
        fragment.append(host);
        void this.loadTarget(entry, target, ctx.sourcePath);
      }
      node.replaceWith(fragment);
      replaced.add(node);
    };
    for (const paragraph of el.matches('p') ? [el] : el.querySelectorAll('p')) {
      const info = ctx.getSectionInfo(paragraph);
      if (!info) continue;
      const lines = info.text.split('\n').slice(info.lineStart, info.lineEnd + 1);
      const rows = imageRows(info.text, true).filter(row => row.line - 1 >= info.lineStart && row.line - 1 <= info.lineEnd);
      const targets = rows.map(row => row.images[0].target);
      if (!targets.length || targets.length !== lines.filter(line => line.trim()).length ||
          !targets.every(htmlTarget)) continue;
      const nodes = Array.from(paragraph.querySelectorAll(embedSelector + ', a[href]'))
        .filter(node => !node.parentElement.closest('.internal-embed[src]'));
      if (nodes.length === targets.length) replace(paragraph, targets);
    }
    const nodes = el.matches(embedSelector) ? [el] : el.querySelectorAll(embedSelector);
    for (const node of nodes) {
      if (replaced.has(node) || node.closest('.feishu-html-embed') ||
          node.parentElement?.closest('.internal-embed[src]')) continue;
      const target = node.getAttribute('src');
      if (target && htmlTarget(target)) replace(node, [target]);
    }
  }
  placeholder(host, title, measure = () => {}, full = false) {
    host.replaceChildren();
    host.textContent = '正在加载 ' + title;
    const entry = {host, title, measure, full};
    this.entries.add(entry);
    return entry;
  }
  unmount(entry) {
    if (!entry) return;
    this.entries.delete(entry);
    entry.modal?.close();
  }
  async loadTarget(entry, target, sourcePath) {
    try {
      const resolved = await resolveHtmlPath(this.plugin.app, target, sourcePath);
      if (!this.entries.has(entry)) return;
      if (!resolved) throw Error('missing HTML');
      Object.assign(entry, resolved);
      await this.refresh(entry);
    } catch {
      if (this.entries.has(entry)) {
        entry.host.textContent = '找不到 HTML 文件 · ' + target;
        entry.measure();
      }
    }
  }
  mount(entry, source, title) {
    const {host} = entry, doc = host.ownerDocument;
    host.replaceChildren();
    entry.title = title;
    const frame = doc.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.title = title;
    entry.frame = frame;
    host.append(frame);
    if (!entry.full) {
      host.classList.add('feishu-html-embed');
      const bar = imageElement(doc, 'div', 'feishu-html-toolbar');
      const label = imageElement(doc, 'div', 'feishu-html-filename');
      const badge = imageElement(doc, 'span', 'feishu-html-badge', '</>');
      badge.setAttribute('aria-hidden', 'true');
      label.append(badge, imageElement(doc, 'span', 'feishu-html-name', title));
      const actions = imageElement(doc, 'div', 'feishu-html-actions');
      entry.toggle = imageButton(actions, '展开全高', null, () => {
        entry.expanded = !entry.expanded;
        this.resize(entry);
      });
      imageButton(actions, '全屏查看', null, () => {
        entry.modal = new FeishuHtmlModal(this, entry);
        entry.modal.open();
      });
      if (entry.path && Platform.isDesktopApp) {
        imageButton(actions, '浏览器打开', null, () => void this.openExternal(entry));
      }
      bar.append(label, actions);
      host.append(bar);
      this.resize(entry);
    }
    this.render(entry, source);
  }
  resize(entry) {
    const height = entry.height ?? HTML_EMBED_HEIGHT;
    entry.frame.style.height = (entry.expanded ? height : Math.min(height, HTML_EMBED_HEIGHT)) + 'px';
    entry.toggle.hidden = height <= HTML_EMBED_HEIGHT;
    const label = entry.expanded ? '收起' : '展开全高';
    entry.toggle.textContent = label;
    entry.toggle.title = label;
    entry.toggle.setAttribute('aria-label', label);
    entry.toggle.setAttribute('aria-expanded', String(Boolean(entry.expanded)));
    entry.measure();
  }
  async openExternal(entry) {
    const adapter = this.plugin.app.vault.adapter;
    if (Platform.isDesktopApp && typeof adapter.getFullPath === 'function') {
      try {
        const {shell} = require('electron');
        const {pathToFileURL} = require('url');
        await shell.openExternal(pathToFileURL(adapter.getFullPath(entry.path)).href);
        return;
      } catch {}
    }
    new Notice('当前设备不支持外部打开本地 HTML');
  }
  async refresh(entry) {
    const revision = entry.revision = (entry.revision || 0) + 1;
    const active = () => this.entries.has(entry) && entry.revision === revision;
    const name = entry.path.split('/').at(-1);
    try {
      const {vault} = this.plugin.app;
      const source = entry.file ? await vault.read(entry.file) : await vault.adapter.read(entry.path);
      if (!active()) return;
      if (entry.frame) this.render(entry, source);
      else this.mount(entry, source, name);
    } catch {
      if (active() && !entry.frame) {
        entry.host.textContent = '无法读取 HTML 文件 · ' + name;
        entry.measure();
      }
    }
  }
  render(entry,source){
    entry.source = source;
    const doc=new DOMParser().parseFromString(source,'text/html');doc.documentElement.dataset.theme=this.theme();
    const style=doc.createElement('style');style.textContent=':root{color-scheme:light dark}html,body{margin:0;min-height:0!important;height:auto!important}:where(body){padding:12px;box-sizing:border-box}html[data-theme="dark"]{color-scheme:dark}html[data-theme="light"]{color-scheme:light}:where(table){border-collapse:collapse;min-width:100%}:where(th,td){border:1px solid #8885;padding:8px 12px;min-width:80px;font-variant-numeric:tabular-nums;word-break:normal;overflow-wrap:break-word}:where(th){white-space:nowrap}';doc.head.prepend(style);
    const script=doc.createElement('script');script.textContent=`(()=>{let last=0;const measure=()=>{const h=Math.ceil(document.body.getBoundingClientRect().height);if(h!==last){last=h;parent.postMessage({type:'feishu-html-embed-resize',height:h},'*')}};new ResizeObserver(measure).observe(document.body);addEventListener('load',measure);addEventListener('message',e=>{if(e.source===parent&&['dark','light'].includes(e.data?.theme)){document.documentElement.dataset.theme=e.data.theme;measure()}});measure()})()`;doc.body.append(script);
    const policy = doc.createElement('meta');
    policy.httpEquiv = 'Content-Security-Policy';
    policy.content = "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: blob:; font-src data:;";
    doc.head.prepend(policy);
    entry.frame.srcdoc='<!doctype html>'+doc.documentElement.outerHTML;
  }
}
