'use strict';
// The list belongs to the current repository session. Never persist symbol
// names, source lines or values in preferences.
const watches = [];
const palette = ['#8854d0','#dc6820','#1776ca','#cb437c','#048671','#997316','#5464bc','#bd4343'];
const lang = (en,zh) => language==='zh'?zh:en;
const kindLabels = {
  write:['Assigned','赋值'],update:['Updated','改写'],parameter:['Parameter','形参'],
  pass:['Passed','传入'],return:['Returned','返回'],read:['Read','读取'],alias:['Derived','派生'],
  definition:['Definition','定义'],reference:['Reference','引用']
};
const written = step => step.changed || ['write','update','alias'].includes(step.kind);
const stepLabel = kind => lang(...(kindLabels[kind]||kindLabels.read));
const labelNode = n => n.route || (n.owner && n.kind!=='constant'?n.owner+'.':'') + nodeTitle(n);
const incomingCount = (n,count) => n.kind==='constant' ? amount(count,'reference','个引用方') : amount(count,'caller','个调用方');

function watchOptions(node,variables) {
  const keys=new Set(), names=new Set();
  const constants=(node.constants||[]).filter(c=>{
    if (keys.has(c.key)) return false;
    keys.add(c.key);
    names.add(c.name);
    return true;
  });
  return {constants,variables:node.kind==='constant'?[]:variables.filter(v=>!names.has(v.name))};
}

const matchesWatch=(w,node,name,key)=>key!=null ? w.key===key : w.key==null && w.node.id===node.id && w.name===name;

function restoreWatches(keep) {
  const active=watches[S.watch], open=S.watchOpen;
  const previous=watches.splice(0);
  S.watch=-1;
  S.watchOpen=false;
  if (!keep) return;
  let selected;
  for (const w of previous) {
    const candidates=S.graph.nodes.filter(n=>n.path===w.node.path && n.name===w.node.name && n.owner===w.node.owner && n.kind===w.node.kind);
    let n=candidates.find(n=>n.id===w.node.id) || (candidates.length===1 && candidates[0]);
    if (w.key!=null) {
      const hasKey=node=>node?.constants?.some(c=>c.key===w.key) && S.files.get(node.path)?.status!=='D';
      if (!hasKey(n)) n=S.graph.nodes.find(node=>node.kind==='constant' && hasKey(node)) || S.graph.nodes.find(hasKey);
    }
    if (!n || S.files.get(n.path)?.status==='D') continue;
    const name=w.key!=null?n.constants.find(c=>c.key===w.key).name:w.name;
    const index=track(n,name,w.color,false,w.key);
    if (w===active) selected=index;
  }
  if (selected!=null) S.watch=selected;
  S.watchOpen=open && watches.length>0;
}
function track(node,name,color,redraw=true,key) {
  let index=watches.findIndex(w=>matchesWatch(w,node,name,key));
  if (index<0) {
    const trace=key!=null?traceConstant(S.graph,S.files,node.id,key):traceVariable(S.graph,S.files,node.id,name);
    if (!trace.steps.length) {
      if (redraw) toast(lang('No trace found for this symbol.','未找到该符号的追踪记录。'));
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
    index=watches.push({node,name,key,color,byNode,...trace})-1;
  }
  S.watch=index;
  if (redraw) {
    S.watchOpen=true;
    const active=watches[index];
    // A file view may be scoped to upstream paths only. Include the active
    // entry's other branches when they contain tracked downstream variables.
    if ((S.scope || active.key!=null) && active.steps.some(s=>!S.visible.has(s.id))) chooseEntry(S.active,node.id);
    detail();
    markGraph();
  }
  return index;
}

function trackConstant(node,index) {
  const c=watchOptions(node,[]).constants[index];
  if (c && c.status!=='deleted') track(node,c.name,undefined,true,c.key);
}
function watchPicker(node,f) {
  const {constants,variables}=f.status==='D'?{constants:[],variables:[]}:
    watchOptions(node,node.kind==='constant'?[]:variablesAt(node,f));
  if (!variables.length && !constants.length && !watches.length) return '';
  const prompt=constants.length && variables.length ? lang('Track symbol','添加追踪') : tr(constants.length?'追踪常量':'追踪变量');
  const direct=node.kind==='constant' && constants.length===1;
  const group=(label,rows)=>rows.length?`<optgroup label="${label}">${rows.join('')}</optgroup>`:'';
  const options=group(lang('Constants','常量'),constants.map((c,i)=>
    `<option value="constant:${i}" data-constant="${i}" ${c.status==='deleted'?'disabled':''}>${h(c.name)} · L${c.line}</option>`))+
    group(lang('Variables','变量'),variables.map(v=>`<option value="${h(v.name)}">${h(v.name)} · L${v.line}</option>`));
  return `<div class="watch-tools">
    ${direct?`<button class="track-constant" data-act="track" data-constant="0" ${constants[0].status==='deleted'?'disabled':''}>${icon('plus',14)}${tr('追踪常量')}</button>`:
    options?`<label>${icon('plus',14)}<select id="addWatch" aria-label="${prompt}">
    <option value="">${prompt}</option>${options}</select></label>`:''}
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
      <button data-act="watch" data-index="${i}" title="${h(v.node.path+' · '+v.node.name)}">${v.key!=null?icon('lock',12):''}<span class="clip">${h(v.name)}</span></button>
      <button data-act="unwatch" data-index="${i}" title="${lang('Remove','移除')}">${icon('close',12)}</button></div>`).join('')}</div>
    <div class="watch-info clip" title="${h(w.node.path)}">${w.key!=null?tr('常量')+' · ':''}${h(labelNode(w.node))} · ${amount(w.steps.length,'step','步')} · ${lang('Static trace','静态追踪')}
      ${w.truncated?lang(' · Partial',' · 部分结果'):''}</div>
    <div class="watch-steps" style="--v:${w.color}">${w.steps.map((s,i)=>`<button data-act="step" data-index="${i}" class="step ${written(s)?'write':''} ${s.id===S.selected?'here':''}" title="${h(s.code)}">
      <span class="step-kind">${stepLabel(s.kind)}${s.changed?`<small>${tr('有改动')}</small>`:''}</span>
      <span class="clip"><strong>${h(s.from?s.from+' → ':'')}${h(s.name||w.name)}</strong> · ${h(nodeTitle(S.index.get(s.id)))}
      <code class="clip">${h(s.code?.trim().slice(0,220))}</code></span>
      <small>L${s.line}</small></button>`).join('')}</div></div>`;
}

function graphBadges(items) {
  if (!items.length) return '';
  const shown=items.length<=4?items:items.slice(0,3).concat({
    label:'+'+(items.length-3), title:items.slice(3).map(item=>item.title||item.label).join(' · ')
  });
  // Leave room for the arrow between the two badge columns.
  return '<g class="badges">'+shown.map(({label,title,color,changed,event},i)=>{
    const width=color?96:Math.min(96,Math.max(42,label.length*7+18));
    const x=9+i%2*112, y=-15-(Math.ceil(shown.length/2)-1-Math.floor(i/2))*22;
    const extra=event?Math.ceil(Math.max(3,event.length)*6.6)+9:0;
    return `<g transform="translate(${x} ${y})" class="${color?'var-tag':'caller-tag'} ${changed?'written':''}" style="--v:${color||'#235fa5'}">
      <title>${h(title||label)}</title><rect width="${width}" height="19" rx="5"/>
      ${color?'<circle cx="9" cy="9.5" r="3.5"/>':''}
      <text x="${color?16:6}" y="13" data-limit="${width-(color?22:12)-extra}">${h(label)}</text>
      ${event?`<text x="${width-5}" y="13" text-anchor="end">${h(event)}</text>`:''}
    </g>`;
  }).join('')+'</g>';
}
function markGraph() {
  const incoming=S.incoming.get(S.selected)||[];
  const parents=new Map(incoming.map(e=>[e.from,e.kind]));
  for (const card of scene.querySelectorAll('.node')) {
    const id=card.dataset.id;
    const caller=parents.has(id);
    card.classList.toggle('caller',caller);
    card.querySelector('.badges')?.remove();
    const badges=[];
    if (caller) badges.push({label:parents.get(id)==='constant'?tr('引用方'):lang('Caller','调用方')});
    for (const w of watches) {
      const steps=w.byNode.get(id);
      if (!steps) continue;
      const changed=steps.some(written);
      const event=steps.some(s=>s.changed)?tr('有改动'):changed?lang('Changed','改写'):
        steps.some(s=>s.kind==='definition')?stepLabel('definition'):steps.some(s=>s.kind==='reference')?stepLabel('reference'):
        steps.some(s=>s.kind==='pass')?lang('Passed','传递'):lang('Used','使用');
      const name=steps[0].name||w.name;
      const title=w.name+' → '+name+' · '+event;
      badges.push({label:name,title,color:w.color,changed,event});
    }
    if (badges.length) card.insertAdjacentHTML('beforeend',graphBadges(badges));
  }
  fitGraphLabels('.badges [data-limit]');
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
    row.title=entries.map(([w,write])=>w.name+' '+(write?tr('有改动'):lang('used','使用'))).join(' · ');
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
    const constant=watches[index]?.key!=null;
    watches.splice(index,1);
    if (index<S.watch || S.watch===watches.length) S.watch--;
    if (!watches.length) S.watchOpen=false;
    if (constant) chooseEntry(S.active,S.selected,S.tab==='file',S.scope);
  } else if (act==='watches') S.watchOpen=!S.watchOpen;
  else if (act==='watch') S.watch=index;
  detail(page);
  markGraph();
}
document.addEventListener('change',e=>{
  if (e.target.id==='addWatch' && e.target.value) {
    const node=S.index.get(S.selected);
    const index=e.target.selectedOptions[0]?.dataset.constant;
    if (index!=null) trackConstant(node,index);
    else track(node,e.target.value);
  }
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
  dialog((n.kind==='constant'?lang('References','引用方'):lang('Direct callers','直接调用方'))+' · '+nodeTitle(n),incoming.map(e=>{
    const from=S.index.get(e.from);
    return `<button class="item" data-act="caller" data-id="${h(from.id)}" data-line="${e.line}">
      <strong>${icon('branch',15)}<span class="clip">${h(labelNode(from))}</span><span class="spacer"></span>${edgeDescription(e.kind)}</strong>
      <small class="clip">${h(from.path)} · L${e.line}</small></button>`;
  }).join(''));
}
function linkCalls(node) {
  const links = new Map();
  for (const e of S.out.get(node.id)||[]) {
    if (e.kind==='constant') continue;
    const target=S.index.get(e.to);
    const key=e.line+':'+(e.callName || target.name);
    links.set(key,links.has(key)?null:target.id);
  }
  for (const token of document.querySelectorAll('.code-row:not(.del) .func')) {
    const key=token.closest('.code-row').dataset.line+':'+token.textContent;
    const id=links.get(key);
    if (id) {
      const button=document.createElement('span');
      button.className='code-link';
      button.tabIndex=0;
      button.setAttribute('role','link');
      button.dataset.act='node';
      button.dataset.id=id;
      button.textContent=token.textContent;
      button.title=S.index.get(id).path;
      token.replaceChildren(button);
    }
  }
}
