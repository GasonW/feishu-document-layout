const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const context=vm.createContext({require});
vm.runInContext(fs.readFileSync(__dirname+'/layout.js','utf8'),context);
const run=(fn,input)=>JSON.parse(JSON.stringify(context[fn](input)));

test('nested numbering resumes its parent and restarts siblings',()=>{
  const rows=run('listRows','1. A\n   1. B\n      1. C\n      2. D\n   2. E\n2. F');
  assert.deepEqual(rows.map(r=>r.label),['1.','a.','i.','ii.','b.','2.']);
});
test('quoted lists keep quote and list depth independently',()=>{
  const rows=run('listRows','> Summary\n>\n> - A\n>   - B\n>     - C\n>\n> 1. D\n>    1. E\n>       1. F');
  assert.deepEqual(rows.map(r=>r.label),['•','◦','▪','1.','a.','i.']);
  assert.deepEqual(rows.map(r=>r.quote),[1,1,1,1,1,1]);
});
test('frontmatter, code fences, and thematic breaks stay literal',()=>{
  assert.equal(run('listRows','---\n- yaml\n---\n```md\n- code\n```\n---\n> ```md\n> 1. code\n> ```\n- real').length,1);
  assert.deepEqual(run('headingRows','---\ntitle: example\n---\n```md\n# Code\n```\n# Real').map(r=>r.text),['Real']);
});
test('ordered headings number across repeated names and ancestor changes',()=>{
  const text='# 1. A\n## 1. Same\n### 1. Detail\n## 1. Same\n# 1. B\n## 1. Child';
  assert.deepEqual(run('headingRows',text).map(r=>r.label),['1.','1.1','1.1.1','1.2','2.','2.1']);
  assert.deepEqual(run('headingRows','# 1. Inserted\n'+text).map(r=>r.label),['1.','2.','2.1','2.1.1','2.2','3.','3.1']);
});
test('mixed heading styles share the ordered heading sequence',()=>{
  const text='# Plain\n# 1. A\n## 1. B\n### 1. C\n## Plain section\n### 1. D\n## 1. E\n# Plain chapter\n## 1. F\n# 1. G\n## 1. H';
  assert.deepEqual(run('headingRows',text).map(r=>r.label),['','1.','1.1','1.1.1','','1.','1.2','','1.','2.','2.1']);
});
test('ordered headings use real ancestors and honor the initial list value',()=>{
  assert.deepEqual(run('headingRows','## 1. A\n### 1. B\n# 1. C\n## 1. D').map(r=>r.label),['1.','1.1','1.','1.1']);
  assert.deepEqual(run('headingRows','# 3. A\n## 4) B\n## 1. C\n# 1. D').map(r=>r.label),['3.','3.4','3.5','4.']);
});
test('ordered heading markers have precise editable ranges',()=>{
  const text='# 1. **A**\n## 1. B\n### 1.\n## 1.1 Fixed\n## 2025 年度目标\n# 1\\. Literal\n1. List\n---';
  const rows=run('headingRows',text);
  assert.deepEqual(rows.map(r=>r.label),['1.','1.1','1.1.1','','','']);
  assert.deepEqual(rows.filter(r=>r.marker).map(r=>text.slice(r.from,r.to)),['1. ','1. ','1.']);
  assert.deepEqual(run('headingRows','Title\n=====\nChild\n-----').map(r=>r.text),['Title','Child']);
});
test('a note can override the vault default in either direction',()=>{
  assert.equal(context.numberingEnabled('---\nheading-numbering: false\n---\n# A',true),false);
  assert.equal(context.numberingEnabled('---\nheading-numbering: true\n---\n# A',false),true);
  assert.equal(context.numberingEnabled('# A',true),true);
});

test('unnumbered parents start independent sequences and numbered parents supply prefixes',()=>{
  const text='# 交易前必填卡\n### 1. 交易意图\n### 1. 核心支点\n## 未编号分组\n### 1. 分组条目\n### 1. 另一条\n## 1. 有编号分组\n### 1. 子项\n### 1. 子项二';
  assert.deepEqual(run('headingRows',text).map(r=>r.label),['','1.','2.','','1.','2.','1.','1.1','1.2']);
});
test('skipped heading levels use the nearest actual parent without inventing levels',()=>{
  assert.deepEqual(run('headingRows','# 2. 父级\n### 1. 子级\n### 1. 子级二\n## 普通分组\n### 1. 独立编号').map(r=>r.label),['2.','2.1','2.2','','1.']);
});

test('strong activates only after closing delimiters and becomes literal after deletion',()=>{
 for(const text of ['**','**测试','**测试*','**测试**','**测试*','**测试']) {
  assert.equal(run('completedStrongRanges',text).length,text==='**测试**'?1:0,text);
 }
 assert.deepEqual(run('completedStrongRanges','前 **测试** 后'),[{from:2,to:8}]);
 assert.equal(run('completedStrongRanges','**已完成** 和 **未完成').length,1);
 assert.equal(run('completedStrongRanges','__测试__').length,1);
});
test('strong completion ignores code, escaped delimiters and frontmatter',()=>{
 for(const text of ['`**测试**`','```md\n**测试**\n```','---\ntitle: **测试**\n---','\\**测试**','**测试 **','word__test__word'])assert.deepEqual(run('completedStrongRanges',text),[],text);
});

test('paired inline styles remain literal until complete and after deleting the closer',()=>{
 for(const [marker,kind] of [['**','strong'],['__','strong'],['*','em'],['_','em'],['~~','strike'],['==','highlight'],['`','code'],['``','code']]) {
  assert.equal(run('completedInlineRanges',marker+'测试').length,0,marker);
  const ranges=run('completedInlineRanges',marker+'测试'+marker);
  assert.equal(ranges.length,1,marker);assert.equal(ranges[0].kind,kind);
  assert.equal(run('completedInlineRanges',marker+'测试').length,0);
 }
 assert.deepEqual(run('completedInlineRanges','`**不是加粗**`').map(r=>r.kind),['code']);
});

test('inline parsing respects nested styles, multiline paragraphs and block boundaries',()=>{
 assert.deepEqual(run('completedInlineRanges','**粗体 *斜体* 粗体**').map(r=>r.kind),['strong','em']);
 assert.deepEqual(run('completedInlineRanges','***组合***').map(r=>r.kind),['em','strong']);
 assert.equal(run('completedInlineRanges','**跨行\n内容**')[0].kind,'strong');
 assert.equal(run('completedInlineRanges','**跨段\n\n内容**').length,0);
 assert.equal(run('completedInlineRanges','- **一项\n- 另一项**').length,0);
 assert.equal(run('completedInlineRanges','> **引用\n> 内容**')[0].kind,'strong');
 assert.equal(run('completedInlineRanges','- item\n    - **嵌套**')[0].kind,'strong');
 assert.equal(run('completedInlineRanges','    **代码**').length,0);
});
test('links and images require completed destinations including nested parentheses',()=>{
 for(const prefix of ['[标签]','![图片]']) {
  for(const suffix of ['(', '(path', '(path(inner)', '(path "title"'])assert.equal(run('completedInlineRanges',prefix+suffix).filter(r=>['link','image'].includes(r.kind)).length,0,prefix+suffix);
  assert.equal(run('completedInlineRanges',prefix+'(path(inner))').length,1);
  assert.equal(run('completedInlineRanges',prefix+'(<path with spaces> "title")').length,1);
 }
 assert.equal(run('completedInlineRanges','[标签 **加粗**](https://example.com)').filter(r=>r.kind==='strong').length,1);
 assert.equal(run('completedInlineRanges','`[标签](path)`')[0].kind,'code');
 assert.equal(run('completedInlineRanges','[引用][尚未定义]').length,0);
});

test('block prefix deletion removes list or heading syntax in one edit',()=>{
 for(const prefix of ['1. ','- ','* ','### ','1. > ']) {
  const text=prefix+'正文';
  assert.deepEqual(JSON.parse(JSON.stringify(context.blockPrefixEdit(text,prefix.length))),{from:0,to:prefix.length});
  assert.equal(context.blockPrefixEdit(text,text.length),null);
 }
 assert.equal(context.blockPrefixEdit('```\n1. text\n```',7),null);
 assert.equal(context.blockPrefixEdit('123#',4),null);
});

test('ordered heading shortcuts require a final space and preserve standard Markdown',()=>{
  for(let level=1;level<=6;level++) {
    const text='1. '+'#'.repeat(level);
    const change=context.orderedHeadingShortcut(text,text.length,' ');
    assert.equal(change.insert,'#'.repeat(level)+' 1. ');
    assert.equal(change.to,text.length);
  }
  for(const text of ['```\n1. #','    1. #','1. #######','普通 1. #','> 1. #'])
    assert.equal(context.orderedHeadingShortcut(text,text.length,' '),null);
  assert.equal(context.orderedHeadingShortcut('1. #',4,'x'),null);
});

test('callout editing hides only container syntax and skips fenced examples',()=>{
 const text='> [!note] 提示\n> 正文 **加粗**\n>\n> 第二段\n\n普通文字';
 const rows=run('calloutRows',text);
 assert.equal(rows.length,4);
 assert.equal(text.slice(rows[0].to,rows[1].start-1),'提示');
 assert.equal(rows[3].last,true);
 assert.equal(rows[1].title,false);
 assert.equal(run('calloutRows','```md\n> [!note] example\n```').length,0);
 assert.equal(run('calloutRows','> normal quote').length,0);
});

test('callout shortcut creates a standard editable block outside code',()=>{
 assert.equal(context.calloutShortcut('/callout',8).insert,'> [!note] 提示\n> ');
 assert.equal(context.calloutShortcut('```\n/callout',12),null);
 assert.equal(context.calloutShortcut('text /callout',13),null);
});
test('callout colors are validated, shared by all rows, and hide metadata',()=>{
 const text='> [!note|feishu:fg=red;border=none;fill=yellow] 标题\n> 内容';
 const rows=run('calloutRows',text);
 assert.equal(rows.length,2);
 assert.equal(text.slice(rows[0].to, text.indexOf('\n')),'标题');
 assert.equal(rows[0].style,rows[1].style);
 assert.match(rows[0].style,/--feishu-callout-border:transparent/);
 assert.equal(context.calloutColorStyle('feishu:fg=url(bad);fill=unknown'), '');
});

test('changing callout colors leaves the title and its caret outside the replaced range',()=>{
 const before='> [!note] 标题内容';
 const after='> [!note|feishu:fill=red] 标题内容';
 const change=context.calloutColorChange(before,10,after);
 assert.equal(change.from,18);
 assert.equal(change.to,18);
 assert.equal(change.insert,'|feishu:fill=red');
 const reset=context.calloutColorChange(after,10,before);
 assert.equal(after.slice(reset.to-10),'] 标题内容');
 assert.equal(context.calloutColorChange(before,10,before),null);
});
