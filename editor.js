class HeadingNumber extends WidgetType {
  constructor(label) {super();this.label=label;}
  eq(other) {return this.label===other.label;}
  toDOM() {
    const span=document.createElement('span');
    span.className='feishu-heading-number';span.textContent=this.label+' ';
    span.setAttribute('aria-hidden','true');
    return span;
  }
  ignoreEvent() {return true;}
}

function documentExtension(plugin) {
  return ViewPlugin.fromClass(class {
    constructor(view) {this.view=view;plugin.editors.add(view);this.parse(view);this.build(view);}
    destroy() {plugin.editors.delete(this.view);}
    parse(view) {
      const text=view.state.doc.toString();
      this.rows=listRows(text);
      this.inline=completedInlineRanges(text);
      this.headings=numberingEnabled(text,plugin.numberHeadings)?headingRows(text):[];
    }
    update(update) {
      if(update.docChanged || update.transactions.some(t=>t.effects.some(e=>e.is(refreshLayout))))this.parse(update.view);
      if(update.docChanged || update.viewportChanged || update.selectionSet || update.transactions.some(t=>t.effects.some(e=>e.is(refreshLayout))) || update.startState.field(editorLivePreviewField,false)!==update.state.field(editorLivePreviewField,false))this.build(update.view);
    }
    build(view) {
      const ranges=[];
      if(!view.state.field(editorLivePreviewField,false)){this.decorations=Decoration.none;return;}
      for(const span of this.inline)if(view.visibleRanges.some(r=>span.to>r.from&&span.from<r.to)) {
        if(span.kind==='image')continue; // Native image widgets retain their own lifecycle.
        ranges.push(Decoration.mark({class:'feishu-complete-'+span.kind}).range(span.from,span.to));
        for(const mark of span.marks)ranges.push(Decoration.mark({class:'feishu-inline-syntax'}).range(mark.from,mark.to));
      }
      const visible=row=>view.visibleRanges.some(r=>row.start>=r.from && row.start<=r.to);
      for(const row of this.rows) {
        if(!visible(row))continue;
        ranges.push(Decoration.line({class:'feishu-list-line'+(row.quote?' feishu-quote-list':''),attributes:{style:`--feishu-list-depth:${row.depth};--feishu-quote-depth:${row.quote}`}}).range(row.start));
        if(!row.task) {
          // The native editor retains quote/list indentation as literal source text.
          if(row.quote && row.from>row.prefix)ranges.push(Decoration.replace({}).range(row.prefix,row.from));
          ranges.push(Decoration.mark({class:'feishu-list-marker',attributes:{'data-label':row.label,'data-kind':row.ordered?'ordered':'bullet'}}).range(row.from,row.to));
        }
      }
      for(const row of this.headings)if(row.label && visible(row)) {
        ranges.push(Decoration.replace({widget:new HeadingNumber(row.label)}).range(row.from,row.to));
      }
      this.decorations=Decoration.set(ranges,true);
    }
  },{decorations:value=>value.decorations});
}
