function imageElement(doc, tag, cls, text) {
  const el = doc.createElement(tag);
  if (cls) el.className = cls;
  if (text !== undefined) el.textContent = text;
  return el;
}

function imageButton(parent, label, icon, action) {
  const button = imageElement(parent.ownerDocument,'button','feishu-image-button');
  button.type = 'button';button.title = label;button.setAttribute('aria-label',label);
  if (icon) setIcon(button,icon);else button.textContent = label;
  button.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();action(event);});
  parent.append(button);
  return button;
}

class ImageRowWidget extends WidgetType {
  constructor(layout,row,path) {super();this.layout=layout;this.row=row;this.path=path;}
  eq(other) {return this.path===other.path && this.row.raw===other.row.raw && this.row.from===other.row.from;}
  toDOM(view) {return this.layout.renderRow(this.row,this.path,view.dom.ownerDocument,()=>view.requestMeasure());}
  ignoreEvent() {return true;}
}

function imageEditorExtension(layout) {
  const build = state=>{
    if (!state.field(editorLivePreviewField,false)) return Decoration.none;
    const path = state.field(editorInfoField,false)?.file?.path;
    if (!path) return Decoration.none;
    const rows = imageRows(state.doc.toString()), ranges=[];
    for (const row of rows) {
      ranges.push(Decoration.replace({widget:new ImageRowWidget(layout,row,path),block:true}).range(row.from,row.to));
    }
    return Decoration.set(ranges,true);
  };
  return StateField.define({
    create:build,
    update(value,tr) {
      return tr.docChanged || tr.effects.some(e=>e.is(refreshLayout)) || tr.startState.field(editorLivePreviewField,false)!==tr.state.field(editorLivePreviewField,false) || tr.startState.field(editorInfoField,false)?.file?.path!==tr.state.field(editorInfoField,false)?.file?.path ? build(tr.state) : value;
    },
    provide:field=>[EditorView.decorations.from(field),EditorView.atomicRanges.of(view=>view.state.field(field))]
  });
}

class ImageLayouts {
  constructor(plugin) {this.plugin=plugin;this.app=plugin.app;this.cards=new WeakMap();this.sizes=new Map();this.queue=Promise.resolve();}
  load() {
    const p=this.plugin;
    this.extension=imageEditorExtension(this);
    p.registerEditorExtension(Prec.highest(this.extension));
    p.registerMarkdownPostProcessor((el,ctx)=>this.reading(el,ctx));
    p.registerDomEvent(document,'pointermove',event=>this.move(event),true);
    p.registerDomEvent(document,'pointerup',event=>this.release(event),true);
    p.registerDomEvent(document,'pointercancel',()=>this.cancel(),true);
    p.registerDomEvent(document,'keydown',event=>{if(event.key==='Escape')this.cancel();},true);
    p.register(()=>{
      this.cancel();
      this.app.workspace.iterateAllLeaves(leaf=>{if(leaf.view instanceof MarkdownView)leaf.view.previewMode.rerender(true);});
    });
  }
  reading(el,ctx) {
    if(el.closest('.feishu-image-row'))return;
    for(const paragraph of el.matches('p')?[el]:el.querySelectorAll('p')) {
      if(!paragraph.querySelector('img,.internal-embed') || paragraph.closest('blockquote,li,td,th'))continue;
      const info=ctx.getSectionInfo(paragraph);
      if(!info)continue;
      const rows=imageRows(info.text).filter(r=>r.line-1>=info.lineStart && r.line-1<=info.lineEnd);
      if(!rows.length)continue;
      const section=info.text.split('\n').slice(info.lineStart,info.lineEnd+1);
      if(section.some((line,i)=>line.trim() && !rows.some(r=>r.line-1===info.lineStart+i)))continue;
      const content=paragraph.ownerDocument.createDocumentFragment();
      for(const row of rows)content.append(this.renderRow(row,ctx.sourcePath,paragraph.ownerDocument));
      paragraph.replaceWith(content);
    }
  }
  source(image,path) {
    if(/^https?:\/\//i.test(image.target))return image.target;
    let target=image.target;
    try {target=decodeURIComponent(target);} catch {}
    const file=this.app.metadataCache.getFirstLinkpathDest(target.split('#')[0],path);
    return file ? this.app.vault.getResourcePath(file) : null;
  }
  renderRow(row,path,doc,measure=()=>{}) {
    const root=imageElement(doc,'div','feishu-image-row');
    root.setAttribute('aria-label','图片行');
    row.images.forEach((image,index)=>{
      const ref=imageIdentity(row,index), card=imageElement(doc,'figure','feishu-image-card');
      const surface=imageElement(doc,'div','feishu-image-surface');
      const img=imageElement(doc,'img','feishu-layout-image');
      img.alt=image.alt;img.draggable=false;
      const src=this.source(image,path);
      if(src){
        const size=this.sizes.get(src);
        if(size){img.width=size.width;img.height=size.height;card.style.flexGrow=String(size.width/size.height);if(row.images.length===1)root.style.maxWidth=(image.width||size.width)+'px';}
        img.src=src;
      }
      else surface.append(imageElement(doc,'span','feishu-image-missing','找不到图片：'+image.target));
      img.addEventListener('load',()=>{
        this.sizes.set(src,{width:img.naturalWidth,height:Math.max(img.naturalHeight,1)});
        img.width=img.naturalWidth;img.height=img.naturalHeight;
        card.style.flexGrow=String(img.naturalWidth/Math.max(img.naturalHeight,1));
        if(row.images.length===1)root.style.maxWidth=(image.width || img.naturalWidth)+'px';
        measure();
      });
      img.addEventListener('error',()=>{img.hidden=true;surface.append(imageElement(doc,'span','feishu-image-missing','无法加载图片：'+image.target));measure();});
      surface.append(img);card.append(surface);card.tabIndex=0;card.setAttribute('aria-label','图片：'+image.alt);
      card.addEventListener('keydown',event=>{
        if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==='c'&&!event.shiftKey&&!event.altKey&&!event.target.closest('textarea,input')){event.preventDefault();event.stopPropagation();void this.copyImage(img);}
      });
      surface.addEventListener('contextmenu',event=>{
        event.preventDefault();event.stopPropagation();card.focus({preventScroll:true});
        new Menu().addItem(item=>item.setTitle('复制图片').setIcon('copy').onClick(()=>void this.copyImage(img))).showAtMouseEvent(event);
      });
      const controls=imageElement(doc,'div','feishu-image-toolbar');
      imageButton(controls,image.meta?.caption?'编辑图注':'添加图注','captions',()=>this.editCaption(card,path,ref,image.meta?.caption||'',measure));
      if(row.images.length>1)imageButton(controls,'图片排版','ellipsis',event=>this.menu(event,path,row,index));
      surface.append(controls);
      if(image.meta?.caption){
        const caption=imageElement(doc,'figcaption','feishu-image-caption',String(image.meta.caption));
        caption.tabIndex=0;caption.setAttribute('aria-label','编辑图注：'+image.meta.caption);
        caption.addEventListener('click',()=>this.editCaption(card,path,ref,image.meta.caption,measure));
        caption.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();this.editCaption(card,path,ref,image.meta.caption,measure);}});
        card.append(caption);
      }
      surface.addEventListener('pointerdown',event=>{
        if(event.button!==0 || event.target.closest('button'))return;
        event.preventDefault();event.stopPropagation();
        card.focus({preventScroll:true});
        this.cancel();this.drag={path,ref,card,root,doc,scroller:card.closest('.cm-scroller,.markdown-preview-view'),x:event.clientX,y:event.clientY,moved:false};
      });
      surface.addEventListener('dragstart',event=>event.preventDefault());
      this.cards.set(card,{path,ref});root.append(card);
    });
    return root;
  }
  async copyImage(img) {
    try {
      if(!img.complete||!img.naturalWidth)throw new Error('图片尚未加载');
      const canvas=img.ownerDocument.createElement('canvas');canvas.width=img.naturalWidth;canvas.height=img.naturalHeight;
      canvas.getContext('2d').drawImage(img,0,0);
      if(Platform.isDesktopApp){
        const {clipboard,nativeImage}=require('electron');
        clipboard.writeImage(nativeImage.createFromDataURL(canvas.toDataURL('image/png')));
      } else {
        const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
        if(!blob)throw new Error('无法读取图片');
        await img.ownerDocument.defaultView.navigator.clipboard.write([new ClipboardItem({'image/png':blob})]);
      }
      new Notice('图片已复制');
    } catch {new Notice('无法复制这张图片，请确认图片已加载且允许读取。');}
  }
  menu(event,path,row,index) {
    const ref=imageIdentity(row,index), menu=new Menu();
    if(index>0)menu.addItem(item=>item.setTitle('向左移动').setIcon('arrow-left').onClick(()=>void this.reorder(path,ref,imageIdentity(row,index-1),'left')));
    if(index<row.images.length-1)menu.addItem(item=>item.setTitle('向右移动').setIcon('arrow-right').onClick(()=>void this.reorder(path,ref,imageIdentity(row,index+1),'right')));
    if(row.images.length>1)menu.addItem(item=>item.setTitle('移到下一行').setIcon('arrow-down').onClick(()=>void this.reorder(path,ref,imageIdentity(row,index===0?1:0),'bottom')));
    menu.showAtMouseEvent(event);
  }
  move(event) {
    const drag=this.drag;if(!drag)return;
    if(!drag.moved && Math.hypot(event.clientX-drag.x,event.clientY-drag.y)<6)return;
    const doc=drag.doc,win=doc.defaultView;
    if(!drag.moved){
      drag.moved=true;drag.card.classList.add('is-dragging');
      this.overlay=imageElement(doc,'div','feishu-image-drag-overlay');doc.body.append(this.overlay);
      this.indicator=imageElement(doc,'div','feishu-image-drop-indicator');this.overlay.append(this.indicator);
      this.hint=imageElement(doc,'div','feishu-image-drag-hint');this.overlay.append(this.hint);
      this.ghost=drag.card.querySelector('img').cloneNode();this.ghost.className='feishu-image-drag-preview';this.ghost.removeAttribute('height');this.ghost.removeAttribute('width');this.overlay.append(this.ghost);
      doc.body.classList.add('feishu-image-dragging');
    }
    event.preventDefault();
    const bounds=drag.scroller?.getBoundingClientRect()||{left:0,top:0,right:win.innerWidth,bottom:win.innerHeight};
    this.overlay.style.clipPath=`inset(${Math.max(0,bounds.top)}px ${Math.max(0,win.innerWidth-bounds.right)}px ${Math.max(0,win.innerHeight-bounds.bottom)}px ${Math.max(0,bounds.left)}px)`;
    const candidates=Array.from((drag.scroller||doc).querySelectorAll('.feishu-image-card')).filter(card=>card!==drag.card&&this.cards.get(card)?.path===drag.path);
    const hit=imageDropTarget(candidates.map(card=>({card,box:card.querySelector('.feishu-image-surface').getBoundingClientRect(),row:card.parentElement.getBoundingClientRect()})),event.clientX,event.clientY,bounds);
    this.drop=null;this.indicator.hidden=true;
    if(hit){
      this.drop={...this.cards.get(hit.card),side:hit.side};
      Object.assign(this.indicator.style,{left:hit.left+'px',top:hit.top+'px',width:hit.width+'px',height:hit.height+'px'});
      this.indicator.hidden=false;
      this.hint.textContent=hit.side==='left'||hit.side==='right'?'松开并排显示':'松开单独成行';
    } else this.hint.textContent='拖到图片边缘或图片之间';
    this.ghost.style.left=Math.max(bounds.left,Math.min(event.clientX+18,bounds.right-180))+'px';this.ghost.style.top=Math.max(bounds.top,event.clientY-32)+'px';
    this.hint.style.left=Math.max(bounds.left,Math.min(event.clientX+18,bounds.right-230))+'px';this.hint.style.top=Math.min(event.clientY+120,bounds.bottom-36)+'px';
    if(drag.scroller){if(event.clientY<bounds.top+36)drag.scroller.scrollTop-=18;else if(event.clientY>bounds.bottom-36)drag.scroller.scrollTop+=18;}
  }
  release(event) {
    const drag=this.drag, drop=this.drop;
    if(!drag)return;
    if(drag.moved){event.preventDefault();event.stopPropagation();}
    this.cancel();
    if(drop)void this.reorder(drag.path,drag.ref,drop.ref,drop.side);
  }
  cancel() {
    this.drag?.card.classList.remove('is-dragging');this.drag?.doc.body.classList.remove('feishu-image-dragging');this.drag=null;this.drop=null;
    this.overlay?.remove();this.overlay=null;this.ghost=null;this.indicator=null;this.hint=null;
    document.body.classList.remove('feishu-image-dragging');
  }
  async reorder(path,source,target,side) {
    try {await this.change(path,text=>moveImage(text,source,target,side));} catch(error){new Notice(error.message);}
  }
  change(path,makeChanges) {
    const task=this.queue.then(async()=>{
      const file=this.app.vault.getFileByPath(path);if(!file)throw new Error('找不到这篇笔记。');
      let editor;
      this.app.workspace.iterateAllLeaves(leaf=>{
        if(leaf.view instanceof MarkdownView && leaf.view.file?.path===path && leaf.view.getMode()==='source')editor=leaf.view.editor;
      });
      if(editor){
        const changes=makeChanges(editor.getValue());
        if(changes.length){
          const view=Array.from(this.plugin.editors).find(view=>view.state.field(editorInfoField,false)?.file?.path===path);
          if(view?.scrollSnapshot)view.dispatch({changes,effects:view.scrollSnapshot(),scrollIntoView:false,userEvent:'input'});
          else {
            const scroll=editor.getScrollInfo();
            editor.transaction({changes:changes.map(c=>({from:editor.offsetToPos(c.from),to:editor.offsetToPos(c.to),text:c.insert}))});
            editor.scrollTo(scroll.left,scroll.top);
          }
        }
      } else await this.app.vault.process(file,text=>applyImageChanges(text,makeChanges(text)));
    });
    this.queue=task.catch(()=>{});
    return task;
  }
  async metadata(path,ref,update) {
    let meta;
    await this.change(path,text=>{
      const change=replaceImageMetadata(text,ref,old=>update({...old,id:old.id||crypto.randomUUID()}));
      meta=change.meta;return [change];
    });
    return meta;
  }
  editCaption(card,path,ref,value,measure) {
    if(card.querySelector('textarea')){card.querySelector('textarea').focus();return;}
    const doc=card.ownerDocument,caption=card.querySelector('figcaption')||imageElement(doc,'figcaption','feishu-image-caption');
    const input=imageElement(doc,'textarea','feishu-image-caption-input');
    input.value=value;input.placeholder='添加图片说明…';input.setAttribute('aria-label','图片说明');input.rows=1;
    caption.replaceChildren(input);card.append(caption);
    const resize=()=>{input.style.height='auto';input.style.height=input.scrollHeight+'px';measure();};
    input.addEventListener('input',resize);
    let done=false;
    const cancel=()=>{if(done)return;done=true;caption.textContent=value;if(!value)caption.remove();measure();};
    const save=async()=>{
      if(done)return;
      const text=input.value.trim();
      if(text===value){cancel();return;}
      done=true;input.disabled=true;
      try {
        await this.metadata(path,ref,meta=>({...meta,caption:text}));
        caption.textContent=text;if(!text)caption.remove();measure();
      }catch(error){done=false;input.disabled=false;input.focus();new Notice(error.message);}
    };
    input.addEventListener('keydown',event=>{
      event.stopPropagation();
      if(event.isComposing)return;
      if(event.key==='Escape'){event.preventDefault();cancel();}
      if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();void save();}
    });
    input.addEventListener('blur',()=>void save());
    input.addEventListener('pointerdown',event=>event.stopPropagation());
    input.focus();resize();
  }
}
