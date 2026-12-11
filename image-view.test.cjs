const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync('image-view.js','utf8');
const load=globals=>vm.runInNewContext(source+';ImageLayouts',{WidgetType:class{},...globals});
test('image edits use a mapped CodeMirror scroll snapshot without requesting cursor scroll',async()=>{
  class MarkdownView {}
  const editor={getValue:()=> 'before'};
  const view=Object.assign(new MarkdownView(),{file:{path:'test.md'},getMode:()=> 'source',editor});
  const snapshot={anchor:1000};let transaction;
  const cm={state:{field:()=>({file:view.file})},scrollSnapshot:()=>snapshot,dispatch:t=>{transaction=t;}};
  const app={vault:{getFileByPath:()=>view.file},workspace:{iterateAllLeaves:fn=>fn({view})}};
  const Images=load({MarkdownView,editorInfoField:'info'});
  const changes=[{from:4,to:6,insert:'after'}];
  await new Images({app,editors:new Set([cm])}).change('test.md',()=>changes);
  assert.equal(transaction.effects,snapshot);assert.equal(transaction.scrollIntoView,false);assert.equal(transaction.changes,changes);
});
test('copy image places image pixels on the desktop clipboard',async()=>{
  let copied,drawn;const notices=[];
  const Images=load({Platform:{isDesktopApp:true},Notice:class{constructor(s){notices.push(s);}},require:name=>{
    assert.equal(name,'electron');return {clipboard:{writeImage:image=>{copied=image;}},nativeImage:{createFromDataURL:data=>({data})}};
  }});
  const canvas={getContext:()=>({drawImage:img=>{drawn=img;}}),toDataURL:()=> 'data:image/png;base64,test'};
  const img={complete:true,naturalWidth:200,naturalHeight:120,ownerDocument:{createElement:()=>canvas}};
  await new Images({app:{}}).copyImage(img);
  assert.equal(drawn,img);assert.equal(canvas.width,200);assert.equal(canvas.height,120);assert.equal(copied.data,'data:image/png;base64,test');assert.deepEqual(notices,['图片已复制']);
});
