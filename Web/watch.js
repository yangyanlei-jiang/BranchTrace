'use strict';
// The list belongs to the current repository session. Never persist variable
// names, source lines or values in preferences.
const watches = [];
const palette = ['#8854d0','#dc6820','#1776ca','#cb437c','#048671','#997316','#5464bc','#bd4343'];
const lang = (en,zh) => language==='zh'?zh:en;
const kindLabels = {
  write:['Assigned','赋值'],update:['Updated','改写'],parameter:['Parameter','形参'],
  pass:['Passed','传入'],return:['Returned','返回'],read:['Read','读取'],alias:['Derived','派生']
};
const written = step => ['write','update','alias'].includes(step.kind);
const stepLabel = kind => lang(...(kindLabels[kind]||kindLabels.read));
const labelNode = n => n.route || (n.owner?n.owner+'.':'') + nodeTitle(n);

function restoreWatches(keep) {
  const previous=watches.splice(0);
  S.watch=-1;
  S.watchOpen=false;
  if (!keep) return;
  for (const w of previous) {
    const candidates=S.graph.nodes.filter(n=>n.path===w.node.path && n.name===w.node.name && n.owner===w.node.owner);
    const n=candidates.find(n=>n.id===w.node.id) || (candidates.length===1 && candidates[0]);
    if (n && S.files.get(n.path).status!=='D') track(n,w.name,w.color,false);
  }
}
function track(node,name,color,redraw=true) {
  let index=watches.findIndex(w=>w.node.id===node.id && w.name===name);
  if (index<0) {
    const trace=traceVariable(S.graph,S.files,node.id,name);
    if (!trace.steps.length) {
      if (redraw) toast(lang('No uses found for this variable.','未找到该变量的使用位置。'));
      return;
    }
    const taken=new Set(watches.map(w=>w.color));
    color ||= palette.find(c=>!taken.has(c));
    if (!color) {
      let i=watches.length;
      do { color='#'+((i++*7919*137)%0xffffff).toString(16).padStart(6,'0'); } while(taken.has(color));
    }
    const byNode=new Map();
    for (const step of trace.steps) {
      if (!byNode.has(step.id)) byNode.set(step.id,[]);
      byNode.get(step.id).push(step);
    }
    index=watches.push({node,name,color,byNode,...trace})-1;
  }
  S.watch=index;
  if (redraw) {
    S.watchOpen=true;
    const active=watches[index];
    // A file view may be scoped to upstream paths only. Include the active
    // entry's other branches when they contain tracked downstream variables.
    if (S.scope && active.steps.some(s=>!S.visible.has(s.id))) chooseEntry(S.active,node.id);
    detail();
    markGraph();
  }
}

function watchPicker(node,f) {
  const options=f.status==='D'?[]:variablesAt(node,f);
  if (!options.length && !watches.length) return '';
  const prompt=lang('Track variable','追踪变量');
  return `<div class="watch-tools">
    ${options.length?`<label>${icon('plus',14)}<select id="addWatch" aria-label="${prompt}">
    <option value="">${prompt}</option>${options.map(v=>`<option value="${h(v.name)}">${h(v.name)} · L${v.line}</option>`).join('')}</select></label>`:''}
    <span class="spacer"></span>
    ${watches.length?`<button data-act="watches" class="${S.watchOpen?'show':''}">${watches.slice(0,5).map(w=>dot(w.color)).join('')} ${lang('Watch','追踪')} (${watches.length}) ${icon('down',12)}</button>`:''}</div>`;
}
const dot=color=>`<i class="watch-dot" style="--v:${color}"></i>`;

function watchPanel() {
  const w=watches[S.watch];
  if (!S.watchOpen || !w) return '';
  return `<div class="watch-panel">
    <div class="watch-list">${watches.map((v,i)=>`<div class="watch-chip ${i===S.watch?'active':''}" style="--v:${v.color}">
      <input type="color" value="${v.color}" data-color="${i}" title="${lang('Change color','修改颜色')} · ${h(v.name)}" aria-label="${lang('Color for','修改颜色')} ${h(v.name)}">
      <button data-act="watch" data-index="${i}" title="${h(v.node.path+' · '+v.node.name)}">${h(v.name)}</button>
      <button data-act="unwatch" data-index="${i}" title="${lang('Remove','移除')}">${icon('close',12)}</button></div>`).join('')}</div>
    <div class="watch-info clip" title="${h(w.node.path)}">${h(labelNode(w.node))} · ${amount(w.steps.length,'step','步')} · ${lang('Static trace','静态追踪')}
      ${w.truncated?lang(' · Partial',' · 部分结果'):''}</div>
    <div class="watch-steps" style="--v:${w.color}">${w.steps.map((s,i)=>`<button data-act="step" data-index="${i}" class="step ${written(s)?'write':''} ${s.id===S.selected?'here':''}" title="${h(s.code)}">
      <span class="step-kind">${stepLabel(s.kind)}</span>
      <span class="clip"><strong>${h(s.from?s.from+' → ':'')}${h(s.name)}</strong> · ${h(nodeTitle(S.index.get(s.id)))}
      <code class="clip">${h(s.code?.trim().slice(0,220))}</code></span>
      <small>L${s.line}</small></button>`).join('')}</div></div>`;
}

function markGraph() {
  const incoming=S.incoming.get(S.selected)||[];
  const parents=new Set(incoming.map(e=>e.from));
  for (const card of scene.querySelectorAll('.node')) {
    const id=card.dataset.id;
    const caller=parents.has(id);
    card.classList.toggle('caller',caller);
    card.querySelector('.badges')?.remove();
    const badges=[];
    if (caller) badges.push(`<span class="caller-tag">${lang('Caller','调用方')}</span>`);
    for (const w of watches) {
      const steps=w.byNode.get(id);
      if (!steps) continue;
      const changed=steps.some(written);
      const event=changed?lang('Changed','改写'):steps.some(s=>s.kind==='pass')?lang('Passed','传递'):lang('Used','使用');
      const name=steps[0].name;
      const title=w.name+' → '+name+' · '+event;
      badges.push(`<span class="var-tag ${changed?'written':''}" style="--v:${w.color}" title="${h(title)}">${dot(w.color)}<span class="clip">${h(name)}</span> ${event}</span>`);
    }
    if (badges.length) card.insertAdjacentHTML('beforeend',`<span class="badges">${badges.join('')}</span>`);
  }
  for (const line of scene.querySelectorAll('.wire')) line.classList.toggle('calling', line.dataset.to===S.selected);
}

function markSource() {
  const n=S.index.get(S.selected);
  if (!n || !watches.length) return;
  const colors=new Map();
  for(const watch of watches) {
    for(const step of watch.steps) {
      if (S.index.get(step.id)?.path!==n.path) continue;
      if (!colors.has(step.line)) colors.set(step.line,new Map());
      const line=colors.get(step.line);
      line.set(watch,written(step) || line.get(watch));
    }
  }
  for (const row of document.querySelectorAll('.code-row:not(.del)')) {
    const line=colors.get(Number(row.dataset.line));
    if (!line) continue;
    const entries=[...line];
    row.style.boxShadow=entries.map(([w],i)=>`inset ${3*(i+1)}px 0 ${w.color}`).join(',');
    row.title=entries.map(([w,write])=>w.name+' '+(write?lang('changed','已改写'):lang('used','使用'))).join(' · ');
    if (entries.some(([,write])=>write)) {
      row.classList.add('writing');
      row.style.setProperty('--v',entries.find(([,write])=>write)[0].color);
    }
  }
}
function jumpLine(id,line) {
  goNode(id);
  const n=S.index.get(id);
  const start=n.kind==='file'?1:Math.max(1,n.line-1);
  S.tab='source';
  detail(Math.max(0,Math.floor((line-start)/500)*500));
  const row=$('.code-row[data-line="'+Number(line)+'"]');
  if(row) {
    row.classList.add('jump');
    row.scrollIntoView({block:'center'});
  }
  if(S.full) toggleDrawer(true);
}
function watchAction(act,index) {
  if (act==='step') {
    const step=watches[S.watch]?.steps[index];
    if (step) {
      const scroll=$('.watch-steps')?.scrollTop||0;
      jumpLine(step.id,step.line);
      if ($('.watch-steps')) $('.watch-steps').scrollTop=scroll;
    }
    return;
  }
  if (act==='unwatch') {
    watches.splice(index,1);
    if (index<S.watch || S.watch===watches.length) S.watch--;
    if (!watches.length) S.watchOpen=false;
  } else if (act==='watches') S.watchOpen=!S.watchOpen;
  else if (act==='watch') S.watch=index;
  detail(page);
  markGraph();
}
document.addEventListener('change',e=>{
  if (e.target.id==='addWatch' && e.target.value) track(S.index.get(S.selected),e.target.value);
  if (e.target.dataset.color!=null) {
    const index=Number(e.target.dataset.color), value=e.target.value;
    if (!watches[index] || !/^#[a-f0-9]{6}$/i.test(value)) return;
    watches[index].color=value;
    detail(page);
    markGraph();
  }
});
function showCallers() {
  const n=S.index.get(S.selected);
  const incoming=S.incoming.get(n.id)||[];
  dialog(lang('Direct callers','直接调用方')+' · '+nodeTitle(n),incoming.map(e=>{
    const from=S.index.get(e.from);
    return `<button class="item" data-act="caller" data-id="${h(from.id)}" data-line="${e.line}">
      <strong>${icon('branch',15)}<span class="clip">${h(labelNode(from))}</span><span class="spacer"></span>${edgeDescription(e.kind)}</strong>
      <small class="clip">${h(from.path)} · L${e.line}</small></button>`;
  }).join(''));
}
function linkCalls(node) {
  const links = new Map();
  for (const e of S.out.get(node.id)||[]) {
    const target=S.index.get(e.to);
    const key=e.line+':'+(e.callName || target.name);
    links.set(key,links.has(key)?null:target.id);
  }
  for (const token of document.querySelectorAll('.code-row:not(.del) .func')) {
    const key=token.closest('.code-row').dataset.line+':'+token.textContent;
    const id=links.get(key);
    if (id) {
      const button=document.createElement('button');
      button.className='code-link';
      button.dataset.act='node';
      button.dataset.id=id;
      button.textContent=token.textContent;
      button.title=S.index.get(id).path;
      token.replaceChildren(button);
    }
  }
}
