class CalloutControls extends WidgetType {
  constructor(plugin,start){super();this.plugin=plugin;this.start=start;}
  eq(other){return this.start===other.start;}
  toDOM(view){
    const button=document.createElement('button');button.className='feishu-callout-colors';
    button.type='button';button.ariaLabel='调整高亮块颜色';button.title='调整高亮块颜色';setIcon(button,'palette');
    button.addEventListener('mousedown',e=>e.preventDefault());
    button.addEventListener('click',e=>{e.preventDefault();new CalloutColorModal(this.plugin.app,view,this.start).open();});
    return button;
  }
  ignoreEvent(){return true;}
}
class CalloutColorModal extends Modal {
  constructor(app,view,start){super(app);this.view=view;this.start=start;this.original=view.state.doc.lineAt(start).text;this.current=this.original;this.colors=calloutColorValues(this.original.match(/\[![\w-]+\|([^\]]*)\]/)?.[1]||'');}
  onOpen(){
    this.titleEl.textContent='高亮块颜色';this.draw();
  }
  draw(){
    this.contentEl.replaceChildren();
    for(const [key,title] of [['fg','字体颜色'],['border','边框颜色'],['fill','填充颜色']]){
      const label=document.createElement('h4');label.textContent=title;this.contentEl.append(label);
      const grid=document.createElement('div');grid.className='feishu-callout-palette';this.contentEl.append(grid);
      for(const [name,[label,ink,fill]] of Object.entries(calloutPalette)){
        if(key==='fg'&&name==='none')continue;
        const b=document.createElement('button');b.type='button';b.title=label;b.ariaLabel=title+'：'+label;b.setAttribute('aria-pressed',String((this.colors[key]||'default')===name));
        b.textContent=key==='fg'?'A':name==='default'?'默认':name==='none'?'／':'';
        if(key==='fg')b.style.color=ink;else b.style.backgroundColor=key==='fill'?fill:ink;
        b.onclick=()=>{this.colors[key]=name;this.apply();this.draw();};grid.append(b);
      }
    }
    const reset=document.createElement('button');reset.textContent='恢复默认';reset.onclick=()=>{this.colors={};this.apply();this.draw();};this.contentEl.append(reset);
  }
  apply(){
    const line=this.view.state.doc.lineAt(this.start);
    if(line.text!==this.current){new Notice('高亮块已变化，请重新打开颜色面板');this.close();return;}
    const data=Object.entries(this.colors).filter(([,v])=>v!=='default').map(([k,v])=>k+'='+v).join(';');
    const next=line.text.replace(/\[!([\w-]+)(?:\|[^\]]*)?\]/,(_,type)=>'[!'+type+(data?'|feishu:'+data:'')+']');
    const change=calloutColorChange(line.text,line.from,next);
    if(change)this.view.dispatch({changes:change,userEvent:'input'});
    this.current=next;
  }
  onClose(){this.contentEl.replaceChildren();this.view.focus();this.view.requestMeasure();}
}
