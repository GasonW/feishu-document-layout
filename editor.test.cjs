const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
test('moving the cursor into a nested list preserves indentation and marker ranges',()=>{
 const source=fs.readFileSync('layout.js','utf8')+fs.readFileSync('editor.js','utf8');
 const decoration=kind=>spec=>({range:(from,to)=>({kind,spec,from,to})});
 const factory=vm.runInNewContext(source+';documentExtension',{
  require,WidgetType:class{},ViewPlugin:{fromClass:Class=>Class},
  Decoration:{line:decoration('line'),mark:decoration('mark'),replace:decoration('replace'),set:x=>x,none:[]},
  editorLivePreviewField:'live',refreshLayout:{},
 });
 const text='- parent\n  1. first child\n  2. second child';
 const view={state:{doc:{toString:()=>text,lineAt:()=>({number:1})},field:()=>true,selection:{ranges:[{head:0,from:0,to:0}]}},visibleRanges:[{from:0,to:text.length}]};
 const editor=new (factory({editors:new Set(),numberHeadings:false}))(view);
 const before=editor.decorations;
 view.state.doc.lineAt=()=>({number:3});view.state.selection.ranges=[{head:30,from:30,to:30}];editor.build(view);
 assert.deepEqual(editor.decorations.map(x=>[x.kind,x.from,x.to]),before.map(x=>[x.kind,x.from,x.to]));
 assert.deepEqual(editor.decorations.filter(x=>x.kind==='line'),before.filter(x=>x.kind==='line'));
 assert.deepEqual(editor.decorations,before);
 assert.deepEqual(Array.from(editor.decorations.filter(x=>x.kind==='mark'),x=>x.spec.attributes['data-label']),['•','a.','b.']);
});

test('heading number widgets remain present on the selected heading',()=>{
 const source=fs.readFileSync('layout.js','utf8')+fs.readFileSync('editor.js','utf8');
 const factory=vm.runInNewContext(source+';documentExtension',{
  require,WidgetType:class{},ViewPlugin:{fromClass:Class=>Class},
  Decoration:{replace:spec=>({range:(from,to)=>({spec,from,to})}),set:x=>x,none:[]},
  editorLivePreviewField:'live',refreshLayout:{},
 });
 const text='# Parent\n### 1. Child';
 const view={state:{doc:{toString:()=>text},field:()=>true,selection:{ranges:[{head:0,from:0,to:0}]}},visibleRanges:[{from:0,to:text.length}]};
 const editor=new (factory({editors:new Set(),numberHeadings:true}))(view);
 const before=editor.decorations;
 view.state.selection.ranges=[{head:20,from:20,to:20}];editor.build(view);
 assert.equal(editor.decorations.length,3);
 assert.equal(editor.decorations.find(r=>r.spec.widget).spec.widget.label,'1.');
 assert.equal(editor.atomic.length,3);
 assert.deepEqual(editor.decorations,before);
 view.state.field=()=>false;editor.build(view);assert.equal(editor.decorations.length,0);
});
