'use strict';
const syntaxTokens = /'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|\$[\w]+|\b(?:public|static|protected|private|class|function|const|let|var|if|else|return|async|await|throw|new|use|import|from|export|default|true|false|null|namespace|interface|type|void|package|func|go|defer|struct|range|map|nil|def|self|as|with|elif|None|True|False|try|except|raise|final|extends|implements|throws|for|in|while|switch|case|break|continue|catch|finally)\b|\b[A-Za-z_]\w*(?=\()|\b\d+\b/;
const codePattern = new RegExp(String.raw`\/\/.*|#[^\[][^]*|` + syntaxTokens.source,'g');
const pythonPattern = new RegExp('#.*|' + syntaxTokens.source,'g');
function highlight(code) {
  if (code.length>1000) return h(code);
  const pattern=/\.py$/i.test(S.index.get(S.selected)?.path) ? pythonPattern : codePattern;
  let out='',pos=0;
  for (const match of code.matchAll(pattern)) {
    const token=match[0], start=match.index;
    const cls=/^[/#]/.test(token)?'comment':/^['"]/.test(token)?'string':token[0]==='$'?'var':code[start+token.length]==='('?'func':'keyword';
    out+=h(code.slice(pos,start))+`<span class="${cls}">${h(token)}</span>`;
    pos=start+token.length;
  }
  return out+h(code.slice(pos));
}
function row(num,sign,content,cls='') {
  return `<div data-line="${num}" class="code-row ${cls}"><span class="num">${num}</span><span class="sign">${sign}</span><code>${highlight(content)}</code></div>`;
}
function patchRows(file,n,all) {
  const sections=file.patch.replaceAll('\r\n','\n').replace(/\n$/, '').split(/^@@ /m);
  const head=sections.shift();
  const keys=new Set(n.hunks);
  const items=[];
  sections.forEach((section,index)=>{
    if (!all && keys.size && !keys.has(index)) return;
    const [heading,...lines]=section.split('\n');
    const nums=/^-(\d+)(?:,\d+)? \+(\d+)/.exec(heading);
    if (!nums) return;
    let before=+nums[1],after=+nums[2];
    // An added file may be one giant hunk spanning every method. Limit
    // the node view to this declaration while keeping the full file tab.
    const scope=!all && n.kind!=='file' && n.endLine && ['A','?','D'].includes(file.status);
    const header=scope ? 'L'+n.line+'–'+n.endLine : '@@ '+heading;
    items.push(()=>`<div class="hunk">${h(header)}</div>`);
    for (const line of lines) {
      if (!line) continue;
      const mark=line[0];
      const num=mark==='-'?before:mark==='\\'?'':after;
      if (mark!=='+' && mark!=='\\') before++;
      if (mark!=='-' && mark!=='\\') after++;
      if (scope && (num<n.line || num>n.endLine)) continue;
      items.push(()=>row(num,mark==='-'?'−':h(mark),line.slice(1),mark==='+'?'add':mark==='-'?'del':''));
    }
  });
  if (!items.length) {
    items.push(()=>`<div class="notice">${h(diagnostic(file.note) || (file.changed ? tr('没有可显示的文本差异。') : tr('该节点未改动。')))}</div>${head?`<pre>${h(head)}</pre>`:''}`);
  }
  return items;
}
let page=0;
function detail(offset=0) {
  const n=S.index.get(S.selected);
  if(!n){$('#detail').innerHTML=`<div class="nothing">${tr('选择节点查看代码')}</div>`;return;}
  const f=S.files.get(n.path);
  const all=S.tab==='file',source=S.tab==='source',fn=n.kind!=='file';
  const lines=f.content?.split(/\r?\n/) || [];
  if (lines.at(-1)==='') lines.pop();
  let rows;
  if(source){
    const start=fn?Math.max(0,n.line-2):0,end=fn?Math.min(lines.length,(n.endLine||n.line)+1):lines.length;
    const calls=new Set((S.out.get(n.id)||[]).map(e=>e.line));
    rows=lines.slice(start,end).map((l,i)=>()=>row(start+i+1,' ',l,calls.has(start+i+1)?'callline':''));
    if(!rows.length) rows.push(()=>`<div class="notice">${h(diagnostic(f.note)||tr('当前没有可显示的源码。'))}</div>`);
  } else rows=patchRows(f,n,all);
  page=offset;
  const more=rows.length>500;
  const neighbors=[
    ...(S.incoming.get(n.id)||[]).map(e=>({id:e.from,title:tr('上游'),e,caller:true})),
    ...(S.out.get(n.id)||[]).map(e=>({id:e.to,title:edgeDescription(e.kind),e}))
  ];
  const callers=S.incoming.get(n.id)?.length||0;
  const label=all?leaf(f.path):nodeTitle(n);
  const showDiff=n.changed && fn;
  const fileTab=f.changed;
  $('#detail').innerHTML=`
    <div class="detailhead">
      <div class="detail-title"><h2>${tr('代码详情')}</h2>
       ${callers?`<button data-act="callers" class="caller-button">${icon('branch',13)}${amount(callers,'caller','个调用方')}</button>`:''}
       <span class="spacer"></span>
       ${S.full?actionButton('drawer','close',tr('收起代码')):''}${actionButton('copy','copy',tr('复制文件路径和行号'))}${!S.demo&&f.status!=='D'?actionButton('reveal','folder',tr('在访达中显示')):''}</div>
      <div class="detail-name">${icon(all?'file':glyph(n),18)}<strong class="clip" title="${h(label)}">${h(label)}</strong>
      <span class="spacer"></span>${(all?f:n).changed ? stats(all?f:n) : `<small>${tr('未改动')}</small>`}</div>
      <div class="path" title="${h(f.path)}">${h(f.path)}${all?'':' · L'+n.line}</div>
      ${f.oldPath?`<div class="path">${tr('原路径')} ${h(f.oldPath)}</div>`:''}
    </div>
    ${watchPicker(n,f)}
    <div class="tabs">
      ${showDiff?`<button data-act="diff" class="${S.tab==='diff'?'on':''}">${tr('节点改动')}</button>`:''}
      ${fileTab?`<button data-act="fileTab" class="${all||(!showDiff&&!source)?'on':''}">${tr('文件差异')}</button>`:''}
      <button data-act="source" class="${source?'on':''}">${f.status==='D'?tr('删除前源码'):tr('源码')}</button>
      <span class="spacer"></span>${actionButton('wrap','wrap',tr('自动换行'),S.wrap?'on':'')}
    </div>
    <div class="codearea ${S.wrap?'wrapped':''}">
    ${f.note && f.patch && !source ? `<div class="notice">${h(diagnostic(f.note))}</div>`:''}
    ${rows.slice(page,page+500).map(render=>render()).join('')}</div>
    ${more?`<div class="pages"><button data-act="prev" ${page?'':'disabled'}>${tr('上一页')}</button>${page+1}–${Math.min(rows.length,page+500)} / ${rows.length}<button data-act="more" ${page+500>=rows.length?'disabled':''}>${tr('下一页')}</button></div>`:''}
    ${watchPanel()}
    ${neighbors.length && !S.watchOpen?`<div class="links"><h4>${tr('相邻节点')}</h4>${neighbors.slice(0,60).map(({id,title,e,caller})=>{
      const other=S.index.get(id);
      return `<button class="row" data-act="${caller?'caller':'node'}" data-line="${e.line}" data-id="${h(id)}" title="${h(other.path)}">
        <small>${title}</small><b class="clip">${h(nodeTitle(other))}</b><span class="clip">${h(leaf(other.path))}</span><span class="spacer"></span><small>L${e.line}</small>${icon('next',13)}</button>`;
    }).join('')}</div>`:''}`;
  markSource();
  linkCalls(n);
}
