function columns(text) {
  let n = 0;
  for (const c of text) n += c === '\t' ? 4 - n % 4 : 1;
  return n;
}
function alpha(n) {
  let out = '';
  while (n > 0) { n--; out = String.fromCharCode(97 + n % 26) + out; n = Math.floor(n / 26); }
  return out;
}
function roman(n) {
  if (n < 1 || n > 3999) return String(n);
  let out = '';
  for (const [v, label] of [[1000,'m'],[900,'cm'],[500,'d'],[400,'cd'],[100,'c'],[90,'xc'],[50,'l'],[40,'xl'],[10,'x'],[9,'ix'],[5,'v'],[4,'iv'],[1,'i']]) {
    while (n >= v) { out += label; n -= v; }
  }
  return out;
}
function listRows(text) {
  const rows = [];
  let offset = 0, stack = [], fence = null, frontmatter = false, quoteDepth = 0;
  for (const [index, raw] of text.split('\n').entries()) {
    const lineStart = offset; offset += raw.length + 1;
    if (index === 0 && raw.trim() === '---') { frontmatter = true; continue; }
    if (frontmatter) { if (/^(---|\.\.\.)\s*$/.test(raw)) frontmatter = false; continue; }
    const quote = raw.match(/^(?:[ \t]*>[ \t]?)+/);
    const prefix = quote ? quote[0].length : 0;
    const q = quote ? (quote[0].match(/>/g) || []).length : 0;
    const line = raw.slice(prefix), indent = columns((line.match(/^[ \t]*/) || [''])[0]);
    const code = line.trimStart().match(/^(`{3,}|~{3,})/);
    if (fence) { if (code && code[1][0] === fence[0] && code[1].length >= fence.length) fence = null; continue; }
    if (code) { fence = code[1]; continue; }
    if (q !== quoteDepth) { stack = []; quoteDepth = q; }
    const match = line.match(/^([ \t]*)(?:(\d+)([.)])|([-+*]))([ \t]+)(.*)$/);
    if (!match || /^\s*(?:[-*_]\s*){3,}$/.test(line)) {
      if (line.trim() && (!stack.length || indent < stack[stack.length-1].contentIndent)) stack = [];
      continue;
    }
    if (!stack.length && indent >= 4) continue;
    while (stack.length && indent < stack[stack.length-1].indent) stack.pop();
    if (stack.length && indent > stack[stack.length-1].indent && indent < stack[stack.length-1].contentIndent) continue;
    const ordered = match[2] !== undefined;
    const kind = ordered ? match[3] : match[4];
    if (!stack.length || indent > stack[stack.length-1].indent) {
      stack.push({indent,contentIndent:indent,kind,count:ordered ? Number(match[2])-1 : 0});
    } else if (kind !== stack[stack.length-1].kind) {
      stack[stack.length-1] = {indent,contentIndent:indent,kind,count:ordered ? Number(match[2])-1 : 0};
    }
    const state = stack[stack.length-1], marker = ordered ? match[2]+match[3] : match[4];
    state.contentIndent = indent + marker.length + columns(match[5]);
    state.count++;
    const depth = stack.length-1, style = depth % 3;
    const label = ordered ? (style === 0 ? String(state.count) : style === 1 ? alpha(state.count) : roman(state.count)) + '.' : ['•','◦','▪'][style];
    const task = /^\[[^\]]\](?:\s|$)/.test(match[6]);
    rows.push({line:index+1,start:lineStart,from:lineStart+prefix+match[1].length,to:lineStart+prefix+match[1].length+marker.length,depth,label,ordered,task,quote:q,prefix:lineStart+prefix});
    const nestedFence = match[6].match(/^(`{3,}|~{3,})/);
    if (nestedFence) fence = nestedFence[1];
  }
  return rows;
}

function numberedHeadings(headings) {
  const root = {sequence: '', counts: new Map()}, stack = [];
  return headings.map(heading => {
    while (stack.length && stack.at(-1).level >= heading.level) stack.pop();
    const parent = stack.at(-1) || root;
    const marker = heading.level <= 3 && heading.text.match(/^(\d{1,9})[.)](?:[ \t]+|$)/);
    let sequence = '';
    if (marker) {
      const count = parent.counts.has(heading.level)
        ? parent.counts.get(heading.level) + 1 : Number(marker[1]);
      parent.counts.set(heading.level, count);
      sequence = parent.sequence ? parent.sequence + '.' + count : String(count);
    }
    stack.push({level: heading.level, sequence, counts: new Map()});
    if (!marker) return {...heading, label: '', marker: ''};
    const label = sequence + (sequence.includes('.') ? '' : '.');
    return {...heading, label, marker: marker[0], to: heading.from + marker[0].length};
  });
}

function headingRows(text) {
  let offset = 0, fence = null, frontmatter = false;
  const headings = [], lines = text.split('\n');
  for (let index=0;index<lines.length;index++) {
    const raw=lines[index], start=offset;offset+=raw.length+1;
    if (index===0 && raw.trim()==='---') {frontmatter=true;continue;}
    if(frontmatter){if(/^(---|\.\.\.)\s*$/.test(raw))frontmatter=false;continue;}
    const code=raw.match(/^ {0,3}(`{3,}|~{3,})/);
    if(fence){if(code && code[1][0]===fence[0] && code[1].length>=fence.length)fence=null;continue;}
    if(code){fence=code[1];continue;}
    const atx=raw.match(/^ {0,3}(#{1,6})(?:[ \t]+(.*)|$)/);
    if(atx){
      const content=atx[2]||'';
      headings.push({line:index+1,start,from:start+raw.length-content.length,level:atx[1].length,text:content.replace(/[ \t]+#+[ \t]*$/,'')});
    } else if(raw.trim() && !/^(?: {4}|\t|\s*[-+*>#]| {0,3}\d{1,9}[.)]\s)/.test(raw) && /^ {0,3}(=+|-+)\s*$/.test(lines[index+1]||'')) {
      headings.push({line:index+1,start,from:start,level:lines[index+1].trim()[0]==='='?1:2,text:raw.trim()});
      offset+=lines[++index].length+1;
    }
  }
  return numberedHeadings(headings);
}

function numberingEnabled(text, defaultValue) {
  const frontmatter=text.match(/^---\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)\s*(?:\r?\n|$)/)?.[1];
  const override=frontmatter?.match(/^heading-numbering:\s*(true|false)\s*(?:#.*)?$/m)?.[1];
  return override===undefined?defaultValue:override==='true';
}

const {parser: inlineMarkdownParser, GFM: inlineGFM} = require('@lezer/markdown');
const highlightDelimiter = {resolve:'Highlight', mark:'HighlightMark'};
const completedMarkdownParser = inlineMarkdownParser.configure([inlineGFM, {
  defineNodes:['Highlight','HighlightMark'],
  parseInline:[{name:'Highlight', parse(cx,next,pos) {
    if(next!==61 || cx.char(pos+1)!==61 || cx.char(pos+2)===61 || cx.char(pos-1)===61)return -1;
    return cx.addDelimiter(highlightDelimiter,pos,pos+2,
      !/\s|^$/.test(cx.slice(pos+2,pos+3)), !/\s|^$/.test(cx.slice(pos-1,pos)));
  }}]
}]);

function completedInlineRanges(text) {
  // Mask frontmatter without changing offsets used by editor decorations.
  const frontmatter=text.match(/^---\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/);
  const input=frontmatter ? frontmatter[0].replace(/[^\r\n]/g,' ')+text.slice(frontmatter[0].length) : text;
  const ranges=[], kinds={StrongEmphasis:'strong',Emphasis:'em',Strikethrough:'strike',Highlight:'highlight',InlineCode:'code',Link:'link',Image:'image'};
  completedMarkdownParser.parse(input).iterate({enter(node) {
    const kind=kinds[node.name];if(!kind)return;
    const marks=[];
    for(let child=node.node.firstChild;child;child=child.nextSibling) {
      if(/Mark$/.test(child.name))marks.push({from:child.from,to:child.to});
    }
    // Reference links are rendered by Obsidian, which owns vault-wide resolution.
    if((kind==='link'||kind==='image')&&!node.node.getChild('URL'))return;
    if(kind==='link') {
      const close=marks.find((mark,index)=>index>0&&text.slice(mark.from,mark.to)===']');
      if(close)marks.splice(1,marks.length-1,{from:close.from,to:node.to});
    }
    ranges.push({from:node.from,to:node.to,kind,marks});
  }});
  return ranges;
}

function completedStrongRanges(text) {
  return completedInlineRanges(text).filter(r=>r.kind==='strong'||r.kind==='strong-em').map(({from,to})=>({from,to}));
}

function blockPrefixEdit(text, position, backward=true) {
  const start=text.lastIndexOf('\n',position-1)+1;
  const end=text.indexOf('\n',start),line=text.slice(start,end<0?text.length:end);
  const prefix=line.match(/^ {0,3}(?:#{1,6}[ \t]+|(?:[-+*]|\d{1,9}[.)])[ \t]+(?:>[ \t]*)?)/);
  if(!prefix || (!listRows(text).some(r=>r.start===start) && !headingRows(text).some(r=>r.start===start)))return null;
  const to=start+prefix[0].length;
  if(backward ? position!==to : position!==start)return null;
  return {from:start,to};
}

function orderedHeadingShortcut(text, position, input) {
  if(input !== ' ')return null;
  const start=text.lastIndexOf('\n',position-1)+1;
  const prefix=text.slice(start,position);
  const match=prefix.match(/^( {0,3})(\d{1,9})[.)][ \t]+(#{1,6})$/);
  if(!match || !listRows(text).some(r=>r.start===start && r.depth===0 && !r.quote))return null;
  return {from:start,to:position,insert:match[1]+match[3]+' '+match[2]+'. '};
}

function calloutRows(text) {
  const rows=[];
  completedMarkdownParser.parse(text).iterate({enter(node){
    if(node.name!=='Blockquote')return;
    const source=text.slice(node.from,node.to), lines=source.split('\n');
    const header=lines[0].match(/^>[ \t]?\[!([\w-]+)(?:\|([^\]]*))?\]([+-]?)[ \t]*/);
    if(!header)return;
    let start=node.from;
    const block=[];
    for(let i=0;i<lines.length;i++) {
      const prefix=i===0?header:lines[i].match(/^>[ \t]?/);
      if(!prefix)break;
      block.push({start,from:start,to:start+prefix[0].length,type:header[1].toLowerCase(),title:i===0,last:false,blank:!lines[i].slice(prefix[0].length).trim(),headerStart:node.from,style:calloutColorStyle(header[2]||'')});
      start+=lines[i].length+1;
    }
    if(block.length)block.at(-1).last=true;
    rows.push(...block);
    return false;
  }});
  return rows;
}

const calloutPalette={default:['默认','',''],gray:['灰色','#8f959e','#f2f3f5'],red:['红色','#f54a45','#fff1f0'],orange:['橙色','#ed6a0c','#fff3e8'],yellow:['黄色','#b88600','#fffbe6'],green:['绿色','#2ea121','#eff9e9'],blue:['蓝色','#3370ff','#edf2ff'],purple:['紫色','#7f3bf5','#f5edff'],none:['无','transparent','transparent']};
function calloutColorValues(metadata) {
 const result={};
 if(!metadata.startsWith('feishu:'))return result;
 for(const part of metadata.slice(7).split(';')){const [key,value]=part.split('=');if(['fg','border','fill'].includes(key)&&Object.hasOwn(calloutPalette,value))result[key]=value;}
 return result;
}
function calloutColorStyle(metadata) {
 const colors=calloutColorValues(metadata);
 return Object.entries(colors).filter(([,v])=>v!=='default').map(([k,v])=>`--feishu-callout-${k}:${calloutPalette[v][k==='fill'?2:1]}`).join(';');
}
function calloutShortcut(text,position) {
 const start=text.lastIndexOf('\n',position-1)+1;
 if(text.slice(start,position)!=='/callout')return null;
 let inCode=false;
 completedMarkdownParser.parse(text).iterate({enter(node){if(['FencedCode','CodeBlock','Frontmatter'].includes(node.name)&&node.from<=start&&node.to>=position)inCode=true;}});
 if(inCode || (text.startsWith('---\n') && text.indexOf('\n---',4)>=position))return null;
 return {from:start,to:position,insert:'> [!note] 提示\n> '};
}

function calloutColorChange(before,offset,after) {
  if(before===after)return null;
  let start=0,end=0;
  while(start<before.length && start<after.length && before[start]===after[start])start++;
  while(end<before.length-start && end<after.length-start && before[before.length-end-1]===after[after.length-end-1])end++;
  return {from:offset+start,to:offset+before.length-end,insert:after.slice(start,after.length-end)};
}
