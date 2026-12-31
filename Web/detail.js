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
// Keep the detail DOM alive across layout changes. It owns the selection,
// scroll position, in-flight Codex reply and the current Git layer.
let linksCollapsed=false;
try { linksCollapsed=localStorage.getItem('branchtrace-links-collapsed')==='1'; } catch {}
function toggleLinks() {
  const button=$('#detail [data-act="links"]');
  if (!button) return;
  linksCollapsed=!linksCollapsed;
  button.setAttribute('aria-expanded',String(!linksCollapsed));
  $('#related-nodes').hidden=linksCollapsed;
  try { localStorage.setItem('branchtrace-links-collapsed',linksCollapsed?'1':'0'); } catch {}
}
function codeFullButton() {
  return actionButton('codeFull',S.codeFull?'shrink':'expand',S.codeFull?
    lang('Exit full-screen code','退出代码全屏'):lang('Full-screen code','代码全屏'));
}
function setCodeFiles(show) {
  $('#desk').classList.toggle('code-files-hidden',!show);
  const button=$('#detail [data-act="codeFiles"]');
  if (!button) return;
  button.title=show?lang('Hide changed files','隐藏变更文件'):lang('Show changed files','显示变更文件');
  button.setAttribute('aria-label',button.title);
  button.setAttribute('aria-expanded',String(show));
}
let entrySearch='', codeFullSelection;
function setCodeFull(value,notify=true) {
  if (value===S.codeFull || (value && !$('#detail .codearea'))) return;
  if (value) codeFullSelection=S.selected;
  if (S.mode==='entries') {
    if (value) entrySearch=$('#search').value;
    $('#search').value=value?'':entrySearch;
  }
  S.codeFull=value;
  $('#desk').classList.toggle('code-full',value);
  setCodeFiles(!value || innerWidth>680);
  sidebar();
  $('#items .current')?.scrollIntoView({block:'nearest'});
  if (!value && S.active) {
    fitGraphLabels('[data-limit]');
    if (camera.auto) fitGraph();
    if (S.selected!==codeFullSelection) focusNode();
  }
  const button=$('#detail [data-act="codeFull"]');
  if (button) {
    const focused=document.activeElement===button;
    button.outerHTML=codeFullButton();
    if (focused) $('#detail [data-act="codeFull"]').focus({preventScroll:true});
  }
  // When launched from the full-screen graph drawer, return to that drawer.
  if (notify && !S.full) send('fullscreen',{value});
}

const minCodeZoom=75, maxCodeZoom=250;
let codeZoom=100;
try {
  const saved=Number(localStorage.getItem('branchtrace-code-zoom'));
  if (Number.isInteger(saved) && saved>=minCodeZoom && saved<=maxCodeZoom) codeZoom=saved;
} catch {}
function codeZoomControls() {
  const minus=lang('Zoom out code','缩小代码')+' · '+shortcut('⌘-');
  const plus=lang('Zoom in code','放大代码')+' · '+shortcut('⌘+');
  const reset=lang('Reset code zoom','重置代码缩放');
  return `<div class="code-zoom" role="group" aria-label="${lang('Code zoom','代码缩放')}">
    <button data-act="codeMinus" title="${minus}" aria-label="${minus}">${icon('minus',13)}</button>
    <button data-act="codeReset" title="${reset}" aria-label="${reset}"></button>
    <button data-act="codePlus" title="${plus}" aria-label="${plus}">${icon('plus',13)}</button>
  </div>`;
}
function renderCodeZoom() {
  $('#detail').style.setProperty('--code-scale',codeZoom/100);
  $('[data-act=codeReset]').textContent=codeZoom+'%';
  $('[data-act=codeMinus]').disabled=codeZoom<=minCodeZoom;
  $('[data-act=codePlus]').disabled=codeZoom>=maxCodeZoom;
}
function zoomCode(value,y) {
  const area=$('#detail .codearea');
  const next=Math.max(minCodeZoom,Math.min(maxCodeZoom,Math.round(value)));
  if (!area?.clientWidth || !Number.isFinite(next) || next===codeZoom) return;
  // Keep the same row under the pointer even when long lines rewrap.
  const rect=area.getBoundingClientRect();
  const row=document.elementFromPoint(rect.left+8,y??rect.top+rect.height/3)?.closest('.code-row,.hunk');
  const top=row?.getBoundingClientRect().top;
  codeZoom=next;
  renderCodeZoom();
  if (row && area.contains(row)) area.scrollTop+=row.getBoundingClientRect().top-top;
  try { localStorage.setItem('branchtrace-code-zoom',String(codeZoom)); } catch {}
}
document.addEventListener('keydown',e=>{
  if (!(e.ctrlKey || e.metaKey) || e.altKey || e.defaultPrevented || e.isComposing ||
      e.target.closest?.('input,textarea,select,[contenteditable]') || $('dialog[open]') ||
      !$('#detail .codearea')?.clientWidth || !['+','=','-'].includes(e.key)) return;
  e.preventDefault();
  zoomCode(codeZoom+(e.key==='-'?-10:10));
});
let pinchZoom;
$('#detail').addEventListener('wheel',e=>{
  if (!(e.ctrlKey || e.metaKey) || !e.target.closest('.codearea') || e.target.closest('#codex-reply')) return;
  e.preventDefault();
  if (pinchZoom || !e.deltaY) return;
  const step=Math.max(1,Math.abs(e.deltaY)*(e.deltaMode?4:0.2));
  zoomCode(codeZoom-Math.sign(e.deltaY)*step,e.clientY);
},{passive:false});
$('#detail').addEventListener('gesturestart',e=>{
  if (!e.target.closest('.codearea') || e.target.closest('#codex-reply')) return;
  e.preventDefault();
  pinchZoom=codeZoom;
});
$('#detail').addEventListener('gesturechange',e=>{
  if (!pinchZoom) return;
  e.preventDefault();
  zoomCode(pinchZoom*e.scale,e.clientY);
});
document.addEventListener('gestureend',()=>{pinchZoom=null;});

let pendingCodeLink;
document.addEventListener('mousedown',e=>{
  clearTimeout(pendingCodeLink);
  if (e.target.closest('.code-zoom')) e.preventDefault();
  // Keep the user's selection intact until the context menu has read it.
  if (e.button===2 && e.target.closest('#detail .code-row') && !e.target.closest('.ai-inline')) e.preventDefault();
},true);
document.addEventListener('click',e=>{
  const link=e.target.closest('.code-link');
  if (!link || !e.detail) return;
  if (e.detail===1 && window.getSelection().isCollapsed)
    pendingCodeLink=setTimeout(()=>{if(link.isConnected) action('node',link);},400);
});
document.addEventListener('dblclick',e=>{
  const link=e.target.closest('.code-link');
  if (link) {
    clearTimeout(pendingCodeLink);
    window.getSelection().selectAllChildren(link);
  }
});
document.addEventListener('keydown',e=>{
  if (e.target.matches?.('.code-link') && ['Enter',' '].includes(e.key)) {
    e.preventDefault();
    action('node',e.target);
  }
});

// Share the exact same range clipping for Copy, Ask AI and Why?. A selection
// can cross line numbers, diff headers, inline explanations and even replies.
function codeSelection(area) {
  const selection=window.getSelection();
  if (!selection?.rangeCount || selection.isCollapsed) return [];
  const range=selection.getRangeAt(0);
  if (!range.intersectsNode(area)) return [];
  const cells=[];
  for (const code of area.querySelectorAll('.code-row > code')) {
    if (!range.intersectsNode(code)) continue;
    const part=document.createRange();
    part.selectNodeContents(code);
    if (range.compareBoundaryPoints(Range.START_TO_START,part)>0)
      part.setStart(range.startContainer,range.startOffset);
    if (range.compareBoundaryPoints(Range.END_TO_END,part)<0)
      part.setEnd(range.endContainer,range.endOffset);
    const text=part.toString();
    if (text || !code.textContent) cells.push({row:code.parentElement,text});
  }
  return cells;
}
function closeCodeMenu() {
  $('#codeMenu')?.remove();
}
document.addEventListener('contextmenu',e=>{
  const row=e.target.closest('#detail .code-row');
  if (!row || e.target.closest('.ai-inline') || S.busy) return;
  clearTimeout(pendingCodeLink);
  e.preventDefault();
  closeFileMenu();
  closeCodeMenu();
  const node=S.index.get(S.selected),file=S.files.get(node.path);
  const selected=codeSelection(row.closest('.codearea'));
  const cells=selected.some(c=>c.row===row) ? selected : [{row,text:row.querySelector('code').textContent}];
  const value=cells.map(c=>c.text).join('\n');
  const canOpen=!S.demo && file.status!=='D' && !!row.dataset.target;
  const menu=document.createElement('div');
  menu.id='codeMenu';
  menu.setAttribute('role','menu');
  menu.setAttribute('aria-label',tr('代码详情'));
  function item(glyph,title,enabled,run) {
    const button=document.createElement('button');
    button.setAttribute('role','menuitem');
    button.disabled=!enabled;
    button.innerHTML=icon(glyph,15)+h(title);
    button.onclick=()=>{
      closeCodeMenu();
      if (row.isConnected && !S.busy) run();
    };
    menu.append(button);
  }
  item('copy',lang('Copy','复制'),!!value,async ()=>{
    if (window.webkit?.messageHandlers?.branchtrace) return send('copy',{value,code:true});
    try { await navigator.clipboard.writeText(value); toast(lang('Copied','复制成功')); }
    catch { toast(tr('复制失败，请重试')); }
  });
  item('sparkle',lang('Ask AI','询问 AI'),!S.demo && !!value.trim() && cells.every(c=>c.row.dataset.line),
    ()=>CodexAI.askCode(cells));
  item('edit',lang('Open in IDE','在 IDE 中打开'),canOpen,()=>{
    const count=file.content?.split(/\r?\n/).length || Number(row.dataset.target);
    const line=Math.max(1,Math.min(Number(row.dataset.target),count));
    if (Number.isSafeInteger(line)) send('openEditor',{path:node.path,line});
  });
  document.body.append(menu);
  menu.style.left=Math.max(6,Math.min(innerWidth-menu.offsetWidth-6,e.clientX))+'px';
  menu.style.top=Math.max(6,Math.min(innerHeight-menu.offsetHeight-6,e.clientY))+'px';
  menu.querySelector('button:enabled')?.focus({preventScroll:true});
});
document.addEventListener('pointerdown',e=>{
  if (!e.target.closest('#codeMenu')) closeCodeMenu();
},true);
document.addEventListener('keydown',e=>{
  const menu=$('#codeMenu');
  if (!menu) return;
  if (e.key==='Escape' || e.key==='Tab') {
    e.preventDefault(); e.stopImmediatePropagation(); closeCodeMenu();
  } else if (e.key==='ArrowUp' || e.key==='ArrowDown') {
    const buttons=[...menu.querySelectorAll('button:enabled')];
    if (!buttons.length) return;
    const change=e.key==='ArrowDown'?1:-1;
    e.preventDefault();
    buttons.at((buttons.indexOf(document.activeElement)+change)%buttons.length)?.focus();
  }
},true);
window.addEventListener('resize',closeCodeMenu);
window.addEventListener('blur',closeCodeMenu);
$('#detail').addEventListener('scroll',closeCodeMenu,true);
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
  closeCodeMenu();
  CodexAI.resetHunks();
  const n=S.index.get(S.selected);
  if (!n) {
    setCodeFull(false);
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
      <div class="detail-title"><button class="square" data-act="codeFiles" aria-controls="changed-files">${icon('panel')}</button><h2>${tr('代码详情')}</h2>
       ${callers?`<button data-act="callers" class="caller-button">${icon('branch',13)}${incomingCount(n,callers)}</button>`:''}
       <span class="spacer"></span>
       ${S.demo||!f.changed?'':CodexAI.button()}
       ${codeFullButton()}${S.full?actionButton('drawer','close',tr('收起代码')):''}${actionButton('copy','copy',tr('复制文件路径和行号'))}${!S.demo&&f.status!=='D'?actionButton('reveal','folder',tr('在访达中显示')):''}</div>
      <div class="detail-name">${icon(all?'file':glyph(n),18)}<strong class="clip" title="${h(label)}">${h(label)}</strong>
      <span class="spacer"></span>${(all?f:n).changed ? stats(all?f:n) : `<small>${tr('未改动')}</small>`}</div>
      <div class="path" title="${h(f.path)}">${h(f.path)}${all?'':' · L'+n.line}</div>
      ${f.oldPath?`<div class="path">${tr('原路径')} ${h(f.oldPath)}</div>`:''}
    </div>
    ${DeskGit.controls(f)}
    <div class="watch-tools">${watchPicker(n,f)}<span class="spacer"></span>${codeZoomControls()}</div>
    <div class="tabs">
      ${showDiff?`<button data-act="diff" title="${lang('Changes related to the selected node','只看与当前节点相关的差异块')}" class="${S.tab==='diff'?'on':''}">${tr('节点改动')}</button>`:''}
      ${fileTab?`<button data-act="fileTab" title="${lang('All changes in this file','查看这个文件的所有差异块')}" class="${all||(!showDiff&&!source)?'on':''}">${tr('文件差异')}</button>`:''}
      <button data-act="source" class="${source?'on':''}">${f.status==='D'?tr('删除前源码'):tr('源码')}</button>
      <span class="spacer"></span><button class="editor-settings" data-act="editorSettings" title="${tr('配置 IDE · 右键代码可在 IDE 中打开')}" aria-label="${tr('配置 IDE · 右键代码可在 IDE 中打开')}">IDE ${icon('down',12)}</button>${actionButton('wrap','wrap',tr('自动换行'),S.wrap?'on':'')}
    </div>
    <div class="codearea ${S.wrap?'wrapped':''}">
    ${S.data.canIncludeWorking===false && f.status!=='D' ? `<div class="notice">${tr('右键选择「在 IDE 中打开」会打开当前工作区的文件，内容和行号可能不同。')}</div>` : ''}
    ${f.note && f.patch && !source ? `<div class="notice">${h(diagnostic(f.note))}</div>`:''}
    ${rows.slice(page,page+500).map(render=>render()).join('')}</div>
    ${more?`<div class="pages"><button data-act="prev" ${page?'':'disabled'}>${tr('上一页')}</button>${page+1}–${Math.min(rows.length,page+500)} / ${rows.length}<button data-act="more" ${page+500>=rows.length?'disabled':''}>${tr('下一页')}</button></div>`:''}
    ${watchPanel()}
    ${neighbors.length && !S.watchOpen?`<div class="links">
      <button data-act="links" aria-controls="related-nodes" aria-expanded="${!linksCollapsed}">
        ${icon('branch',14)}${tr('相邻节点')}<span>${neighbors.length}</span><span class="spacer"></span>${icon('down',15)}
      </button>
      <div id="related-nodes" ${linksCollapsed?'hidden':''}>${neighbors.slice(0,60).map(({id,title,e,caller})=>{
      const other=S.index.get(id);
      return `<button class="row" data-act="${caller?'caller':'node'}" data-line="${e.line}" data-id="${h(id)}" title="${h(other.path)}">
        <small>${title}</small><b class="clip">${h(nodeTitle(other))}</b><span class="clip">${h(leaf(other.path))}</span><span class="spacer"></span><small>L${e.line}</small>${icon('next',13)}</button>`;
    }).join('')}</div></div>`:''}`;
  renderCodeZoom();
  setCodeFiles(!$('#desk').classList.contains('code-files-hidden'));
  markSource();
  linkCalls(n);
  const area=$('#detail .codearea');
  DeskGit.show(f).then(()=>{
    if (area.isConnected && $('#detail .tabs').hidden) CodexAI.detail(true);
  });
  CodexAI.detail();
}
