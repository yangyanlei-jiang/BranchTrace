'use strict';
const statuses={A:'新增',M:'修改',D:'删除',R:'重命名',C:'复制',T:'类型变化','?':'未跟踪',U:'冲突'};
function highlight(code) {
  if (code.length>1000) return h(code);
  const pattern=/\/\/.*|#[^\[][^]*|'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|\$[\w]+|\b(?:public|static|protected|private|class|function|const|let|var|if|else|return|async|await|throw|new|use|import|from|export|default|true|false|null|namespace|interface|type|void)\b|\b[A-Za-z_]\w*(?=\()|\b\d+\b/g;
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
  return `<div class="code-row ${cls}"><span class="num">${num}</span><span class="sign">${sign}</span><code>${highlight(content)}</code></div>`;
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
    items.push(()=>`<div class="hunk">@@ ${h(heading)}</div>`);
    for (const line of lines) {
      if (!line) continue;
      const mark=line[0];
      const num=mark==='-'?before:mark==='\\'?'':after;
      if (mark!=='+' && mark!=='\\') before++;
      if (mark!=='-' && mark!=='\\') after++;
      items.push(()=>row(num,mark==='-'?'−':h(mark),line.slice(1),mark==='+'?'add':mark==='-'?'del':''));
    }
  });
  if (!items.length) {
    items.push(()=>`<div class="notice">${h(file.note || (file.changed ? '没有可显示的文本差异。' : '该节点未改动。'))}</div>${head?`<pre>${h(head)}</pre>`:''}`);
  }
  return items;
}
let page=0;
function detail(offset=0) {
  const n=S.index.get(S.selected);
  if(!n){$('#detail').innerHTML='<div class="nothing">选择节点查看代码</div>';return;}
  const f=S.files.get(n.path);
  const all=S.tab==='file',source=S.tab==='source',fn=n.kind!=='file';
  const lines=f.content?.split(/\r?\n/) || [];
  if (lines.at(-1)==='') lines.pop();
  let rows;
  if(source){
    const start=fn?Math.max(0,n.line-2):0,end=fn?Math.min(lines.length,(n.endLine||n.line)+1):lines.length;
    const calls=new Set((S.out.get(n.id)||[]).map(e=>e.line));
    rows=lines.slice(start,end).map((l,i)=>()=>row(start+i+1,' ',l,calls.has(start+i+1)?'callline':''));
    if(!rows.length) rows.push(()=>`<div class="notice">${h(f.note||'当前没有可显示的源码。')}</div>`);
  } else rows=patchRows(f,n,all);
  page=offset;
  const more=rows.length>500;
  const neighbors=[
    ...(S.incoming.get(n.id)||[]).map(e=>({id:e.from,title:'上游',e})),
    ...(S.out.get(n.id)||[]).map(e=>({id:e.to,title:e.kind==='import'?'引用':'调用',e}))
  ];
  const label=all?leaf(f.path):nodeTitle(n);
  const showDiff=n.changed && fn;
  const fileTab=f.changed;
  $('#detail').innerHTML=`
    <div class="detailhead">
      <div class="detail-title"><h2>代码详情</h2><span class="spacer"></span>
       ${actionButton('copy','copy','复制文件路径和行号')}${!S.demo&&f.status!=='D'?actionButton('reveal','folder','在访达中显示'):''}</div>
      <div class="detail-name">${icon(all?'file':glyph(n),18)}<strong class="clip" title="${h(label)}">${h(label)}</strong>
      <span class="spacer"></span>${(all?f:n).changed ? stats(all?f:n) : '<small>未改动</small>'}</div>
      <div class="path" title="${h(f.path)}">${h(f.path)}${all?'':' · L'+n.line}</div>
      ${f.oldPath?`<div class="path">原路径 ${h(f.oldPath)}</div>`:''}
    </div>
    <div class="tabs">
      ${showDiff?`<button data-act="diff" class="${S.tab==='diff'?'on':''}">节点改动</button>`:''}
      ${fileTab?`<button data-act="fileTab" class="${all||(!showDiff&&!source)?'on':''}">文件差异</button>`:''}
      <button data-act="source" class="${source?'on':''}">${f.status==='D'?'删除前源码':'源码'}</button>
      <span class="spacer"></span>${actionButton('wrap','wrap','自动换行',S.wrap?'on':'')}
    </div>
    <div class="codearea ${S.wrap?'wrapped':''}">
    ${f.note && f.patch && !source ? `<div class="notice">${h(f.note)}</div>`:''}
    ${rows.slice(page,page+500).map(render=>render()).join('')}</div>
    ${more?`<div class="pages"><button data-act="prev" ${page?'':'disabled'}>上一页</button>${page+1}–${Math.min(rows.length,page+500)} / ${rows.length}<button data-act="more" ${page+500>=rows.length?'disabled':''}>下一页</button></div>`:''}
    ${neighbors.length?`<div class="links"><h4>相邻节点</h4>${neighbors.slice(0,60).map(({id,title,e})=>{
      const other=S.index.get(id);
      return `<button class="row" data-act="node" data-id="${h(id)}" title="${h(other.path)}">
        <small>${title}</small><b class="clip">${h(nodeTitle(other))}</b><span class="clip">${h(leaf(other.path))}</span><span class="spacer"></span><small>L${e.line}</small>${icon('next',13)}</button>`;
    }).join('')}</div>`:''}`;
}
