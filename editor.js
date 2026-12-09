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
    destroy() {this.view.dom?.classList.remove('feishu-callout-caret');plugin.editors.delete(this.view);}
    parse(view) {
      const text=view.state.doc.toString();
      this.rows=listRows(text);
      this.callouts=calloutRows(text);
      this.inline=completedInlineRanges(text);
      this.headings=headingRows(text);
      this.numbered=numberingEnabled(text,plugin.numberHeadings);
      this.text=text;
    }
    update(update) {
      if(update.transactions.some(t=>t.isUserEvent?.('undo')))this.literalLine=update.state.doc.lineAt(update.state.selection.main.head).number;
      else if(update.docChanged || (update.selectionSet && update.state.doc.lineAt(update.state.selection.main.head).number!==this.literalLine))this.literalLine=null;
      if(update.docChanged || update.transactions.some(t=>t.effects.some(e=>e.is(refreshLayout))))this.parse(update.view);
      if(update.docChanged || update.viewportChanged || update.selectionSet || update.transactions.some(t=>t.effects.some(e=>e.is(refreshLayout))) || update.startState.field(editorLivePreviewField,false)!==update.state.field(editorLivePreviewField,false))this.build(update.view);
    }
    build(view) {
      const ranges=[],atomic=[];
      const head=view.state.selection.main?.head;
      const active=view.state.field(editorLivePreviewField,false)&&this.callouts.some(row=>{
        const end=this.text.indexOf('\n',row.start);
        return head>=row.start && head<=(end<0?this.text.length:end);
      });
      view.dom?.classList.toggle('feishu-callout-caret',active);
      if(!view.state.field(editorLivePreviewField,false)){this.decorations=Decoration.none;this.atomic=Decoration.none;return;}
      for(const span of this.inline)if(view.visibleRanges.some(r=>span.to>r.from&&span.from<r.to)) {
        if(span.kind==='image')continue; // Native image widgets retain their own lifecycle.
        ranges.push(Decoration.mark({class:'feishu-complete-'+span.kind}).range(span.from,span.to));
        for(const mark of span.marks)ranges.push(Decoration.mark({class:'feishu-inline-syntax'}).range(mark.from,mark.to));
      }
      for(const row of this.callouts)if(view.visibleRanges.some(r=>row.start>=r.from && row.start<=r.to)) {
        ranges.push(Decoration.line({class:'feishu-callout-edit'+(row.title?' feishu-callout-title':'')+(row.last?' feishu-callout-last':'')+(row.blank?' feishu-callout-gap':''),attributes:{'data-callout':row.type,style:row.style}}).range(row.start));
        const range=Decoration.replace({}).range(row.from,row.to);ranges.push(range);atomic.push(range);
        if(row.title)ranges.push(Decoration.widget({widget:new CalloutControls(plugin,row.headerStart),side:1}).range(row.to));
      }
      const visible=row=>row.line!==this.literalLine && view.visibleRanges.some(r=>row.start>=r.from && row.start<=r.to);
      for(const row of this.rows) {
        if(!visible(row))continue;
        ranges.push(Decoration.line({class:'feishu-list-line'+(row.quote?' feishu-quote-list':''),attributes:{style:`--feishu-list-depth:${row.depth};--feishu-quote-depth:${row.quote}`}}).range(row.start));
        const quote=this.text.slice(row.to).match(/^[ \t]+(>[ \t]*)+/);
        if(quote){
          ranges.push(Decoration.line({class:'feishu-list-blockquote'}).range(row.start));
          const from=row.to+this.text.slice(row.to).match(/^[ \t]+/)[0].length;
          const range=Decoration.replace({}).range(from,row.to+quote[0].length);ranges.push(range);atomic.push(range);
        }
        if(!row.task) {
          // The native editor retains quote/list indentation as literal source text.
          if(row.quote && row.from>row.prefix)ranges.push(Decoration.replace({}).range(row.prefix,row.from));
          ranges.push(Decoration.mark({class:'feishu-list-marker',attributes:{'data-label':row.label,'data-kind':row.ordered?'ordered':'bullet'}}).range(row.from,row.to));
        }
      }
      for(const row of this.headings)if(visible(row)) {
        const prefix=this.text.slice(row.start,row.from);
        if(/^ {0,3}#{1,6}[ \t]+$/.test(prefix)) {
          const range=Decoration.replace({}).range(row.start,row.from);ranges.push(range);atomic.push(range);
        }
        if(this.numbered && row.label){const range=Decoration.replace({widget:new HeadingNumber(row.label)}).range(row.from,row.to);ranges.push(range);atomic.push(range);}
      }
      if(this.literalLine){const line=view.state.doc.line(this.literalLine);ranges.push(Decoration.line({class:'feishu-literal-block'}).range(line.from));}
      this.atomic=Decoration.set(atomic,true);
      this.decorations=Decoration.set(ranges,true);
    }
  },{decorations:value=>value.decorations,
    provide:extension=>EditorView.atomicRanges.of(view=>view.plugin(extension)?.atomic||Decoration.none),
    eventHandlers:{keydown(event,view) {
      if(event.key==='Enter' && !event.shiftKey && !event.metaKey && !event.ctrlKey && !view.composing && view.state.field(editorLivePreviewField,false) && view.state.selection.main.empty) {
        const change=calloutShortcut(view.state.doc.toString(),view.state.selection.main.head);
        if(change){view.dispatch({changes:change,selection:{anchor:change.from+change.insert.length},userEvent:'input.type'});return true;}
      }
      if(view.composing||event.isComposing||event.metaKey||event.ctrlKey||event.altKey||event.shiftKey||!['Backspace','Delete'].includes(event.key)||!view.state.field(editorLivePreviewField,false))return false;
      if(view.state.selection.ranges.length!==1||!view.state.selection.main.empty)return false;
      const edit=blockPrefixEdit(view.state.doc.toString(),view.state.selection.main.head,event.key==='Backspace');
      if(!edit)return false;
      view.dispatch({changes:edit,selection:{anchor:edit.from},userEvent:'delete.backward'});
      return true;
    }}
  });
}

function headingInputExtension() {
  return EditorView.inputHandler.of((view,from,to,text)=>{
    if(from!==to || view.composing || view.state.selection.ranges.length!==1 || !view.state.field(editorLivePreviewField,false))return false;
    const change=(text===' '?calloutShortcut(view.state.doc.toString(),from):null)||orderedHeadingShortcut(view.state.doc.toString(),from,text);
    if(!change)return false;
    view.dispatch({changes:change,selection:{anchor:change.from+change.insert.length},userEvent:'input.type'});
    return true;
  });
}
