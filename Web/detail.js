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
function row(num,sign,content,cls='',target=num,old,block) {
  const gutter=old===undefined ? `<span class="num">${num}</span>` :
    `<span class="num old-line">${old}</span><span class="num new-line">${cls==='del'?'':num}</span>`;
  return `<div data-line="${num}" data-target="${target}" data-diff-block="${block??''}" class="code-row ${cls}">${gutter}<span class="sign">${sign}</span><code>${highlight(content)}</code></div>`;
}
let pendingCodeLink;
// Give a second click on a linked method time to select the source location.
document.addEventListener('click',e=>{
  const link=e.target.closest('.code-link');
  if (!link || e.detail===0 || S.demo) return;
  e.stopImmediatePropagation();
  clearTimeout(pendingCodeLink);
  if (e.detail===1) pendingCodeLink=setTimeout(()=>{if(link.isConnected) action('node',link);},320);
},true);
document.addEventListener('dblclick',e=>{
  const row=e.target.closest('#detail .code-row[data-target]');
  if (e.target.closest('.ai-inline') || !row || !row.dataset.target || S.busy) return;
  clearTimeout(pendingCodeLink);
  const node=S.index.get(S.selected), file=node && S.files.get(node.path);
  if (S.demo || !file || file.status==='D') return toast(tr('当前工作区没有可定位的文件。'));
  const count=file.content?.split(/\r?\n/).length || Number(row.dataset.target);
  const line=Math.max(1,Math.min(Number(row.dataset.target),count));
  if (Number.isSafeInteger(line)) send('openEditor',{path:node.path,line});
});
function patchRows(file,n,all,block=null) {
  const sections=file.patch.replaceAll('\r\n','\n').replace(/\n$/, '').split(/^@@ /m);
  const head=sections.shift();
  const keys=new Set(n.hunks);
  const items=[];
  sections.forEach((section,index)=>{
    if (!all && keys.size && !keys.has(index)) return;
    const [heading,...lines]=section.split('\n');
    const nums=/^-(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))?/.exec(heading);
    if (!nums) return;
    let before=+nums[1],after=+nums[3];
    const count=Number(nums[4]??1);
    if (!count) after++;
    // An added file may be one giant hunk spanning every method. Limit
    // the node view to this declaration while keeping the full file tab.
    const scope=!all && n.kind!=='file' && n.endLine && ['A','?','D'].includes(file.status);
    const start=scope?n.line:count?after:before;
    const end=scope?n.endLine:start+(count||Number(nums[2]??1))-1;
    const range=end>start?start+'–'+end:start;
    const number=(block?.index??index)+1;
    items.push(()=>{
      const label=lang('Hunk '+number+' · '+(end>start?'Lines ':'Line ')+range,'块 '+number+' · 行 '+range);
      const tools=lines.length<=500 ? DeskGit.hunkTools(file,index,block) : '';
      // Keep the full block across display pages. For a new/deleted file the
      // node tab deliberately shows only the selected declaration.
      const patch=scope
        ? '@@ '+(file.status==='D'?`-${start},${end-start+1} +0,0`:`-0,0 +${start},${end-start+1}`)+' @@\n'+lines.slice(start-1,end).join('\n')
        : '@@ '+section;
      return `<div class="hunk" data-section="${index}" title="${h('@@ '+heading)}">${S.demo?`<span>${label}</span>`:CodexAI.hunk(number-1,label,patch)}${tools}</div>`;
    });
    for (const line of lines) {
      if (!line) continue;
      const mark=line[0];
      const target=mark==='\\'?'':after;
      const num=mark==='-'?before:mark==='\\'?'':after;
      const old=mark==='+'||mark==='\\'?'':before;
      if (mark!=='+' && mark!=='\\') before++;
      if (mark!=='-' && mark!=='\\') after++;
      if (scope && (num<n.line || num>n.endLine)) continue;
      items.push(()=>row(num,mark==='-'?'−':h(mark),line.slice(1),mark==='+'?'add':mark==='-'?'del':'',target,old,number-1));
    }
  });
  if (!items.length) {
    items.push(()=>`<div class="notice">${h(diagnostic(file.note) || (file.changed ? tr('没有可显示的文本差异。') : tr('该节点未改动。')))}</div>${head?`<pre>${h(head)}</pre>`:''}`);
  }
  return items;
}
let page=0;
function detail(offset=0) {
  CodexAI.resetHunks();
  const n=S.index.get(S.selected);
  if (!n) {
    $('#detail').innerHTML=`<div class="nothing">${tr('选择节点查看代码')}</div>`;
    CodexAI.detail();
    return;
  }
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
    ...(S.incoming.get(n.id)||[]).map(e=>({id:e.from,title:e.kind==='constant'?tr('引用方'):tr('上游'),e,caller:true})),
    ...(S.out.get(n.id)||[]).map(e=>({id:e.to,title:edgeDescription(e.kind),e}))
  ];
  const callers=S.incoming.get(n.id)?.length||0;
  const label=all?leaf(f.path):nodeTitle(n);
  const showDiff=n.changed && fn;
  const fileTab=f.changed;
  $('#detail').innerHTML=`
    <div class="detailhead">
      <div class="detail-title"><h2>${tr('代码详情')}</h2>
       ${callers?`<button data-act="callers" class="caller-button">${icon('branch',13)}${incomingCount(n,callers)}</button>`:''}
       <span class="spacer"></span>
       ${S.demo||!f.changed?'':CodexAI.button()}
       ${S.full?actionButton('drawer','close',tr('收起代码')):''}${actionButton('copy','copy',tr('复制文件路径和行号'))}${!S.demo&&f.status!=='D'?actionButton('reveal','folder',tr('在访达中显示')):''}</div>
      <div class="detail-name">${icon(all?'file':glyph(n),18)}<strong class="clip" title="${h(label)}">${h(label)}</strong>
      <span class="spacer"></span>${(all?f:n).changed ? stats(all?f:n) : `<small>${tr('未改动')}</small>`}</div>
      <div class="path" title="${h(f.path)}">${h(f.path)}${all?'':' · L'+n.line}</div>
      ${f.oldPath?`<div class="path">${tr('原路径')} ${h(f.oldPath)}</div>`:''}
    </div>
    ${DeskGit.controls(f)}
    ${watchPicker(n,f)}
    <div class="tabs">
      ${showDiff?`<button data-act="diff" title="${lang('Changes related to the selected node','只看与当前节点相关的差异块')}" class="${S.tab==='diff'?'on':''}">${tr('节点改动')}</button>`:''}
      ${fileTab?`<button data-act="fileTab" title="${lang('All changes in this file','查看这个文件的所有差异块')}" class="${all||(!showDiff&&!source)?'on':''}">${tr('文件差异')}</button>`:''}
      <button data-act="source" class="${source?'on':''}">${f.status==='D'?tr('删除前源码'):tr('源码')}</button>
      <span class="spacer"></span><button class="editor-settings" data-act="editorSettings" title="${tr('配置 IDE · 双击代码跳转至对应行')}" aria-label="${tr('配置 IDE · 双击代码跳转至对应行')}">IDE ${icon('down',12)}</button>${actionButton('wrap','wrap',tr('自动换行'),S.wrap?'on':'')}
    </div>
    <div class="codearea ${S.wrap?'wrapped':''}">
    ${S.data.canIncludeWorking===false && f.status!=='D' ? `<div class="notice">${tr('双击在 IDE 中打开当前工作区的文件，内容和行号可能不同。')}</div>` : ''}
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
  const area=$('#detail .codearea');
  DeskGit.show(f).then(()=>{
    if (area.isConnected && $('#detail .tabs').hidden) CodexAI.detail(true);
  });
  CodexAI.detail();
}
