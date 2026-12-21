'use strict';
const inspector=document.createElement('section');
inspector.className='inspector';
inspector.hidden=true;
document.body.append(inspector);
const summaries=new WeakMap();
function summaryFor(n) {
  if (!summaries.has(n)) summaries.set(n,changeSummary(n,S.files.get(n.path)));
  return summaries.get(n);
}
function badge(status) {
  const labels={
    added:lang('Added','新增'), modified:lang('Modified','修改'),
    deleted:lang('Deleted','删除'), unchanged:lang('Unchanged','未改动'),
    unknown:lang('Unresolved','待确认')
  };
  return `<small class="kind ${status}">${labels[status]||labels.unknown}</small>`;
}
function hideInspector() {
  inspector.hidden=true;
  inspector.replaceChildren();
}
function locateInspector() {
  if (inspector.hidden) return;
  const anchor=scene.querySelector('.chosen');
  if (!anchor) { hideInspector(); return; }
  const area=view.getBoundingClientRect(), box=anchor.getBoundingClientRect();
  const width=Math.min(345,area.width-20);
  inspector.style.width=width+'px';
  inspector.style.maxHeight=Math.max(160,Math.min(408,area.height-28))+'px';
  const height=inspector.offsetHeight;
  let left=box.right+14, top=box.top-14;
  if (left+width > area.right-10 && box.left-width-14>=10) left=box.left-width-14;
  if (left<10 || left+width>innerWidth-10) {
    left=(box.left+box.right-width)/2;
    top=box.bottom+12+height<=area.bottom ? box.bottom+12 : box.top-height-12;
  }
  inspector.style.left=Math.min(innerWidth-width-10,Math.max(10,left))+'px';
  inspector.style.top=Math.min(area.bottom-height-10,Math.max(area.top+10,top))+'px';
}
function inspectNode(stage='methods') {
  const n=S.index.get(S.selected);
  if(!n || !S.visible.has(n.id)) return;
  const vars=stage==='variables';
  const file=S.files.get(n.path);
  const group=S.graph.nodes.filter(other=>other.path===n.path && other.kind!=='file' && other.changed);
  if(n.kind!=='file' && !group.includes(n)) group.unshift(n);
  if(!group.length) group.push(n);
  group.sort((a,b)=>Number(b===n)-Number(a===n)||a.line-b.line);
  const summary=vars?summaryFor(n):null;
  let content;
  if (vars) {
    const labels=summary.variables;
    const deletions=file.status==='D';
    content=labels.length?labels.map(variable=>{
      const label=variable.name, existing=watches.find(w=>w.node.id===n.id&&w.name===label);
      return `<button class="pick" data-act="track" data-name="${h(label)}" ${deletions?'disabled':''}
        title="${deletions?tr('删除前源码'):tr('追踪变量')} · ${h(label)}">${existing?dot(existing.color):icon('plus',14)}
        <b class="clip">${h(label)}</b><span class="spacer"></span>${badge(variable.status)}<em>L${variable.line}</em></button>`;
    }).join(''):`<p>${lang('No traceable variables in this step.','该步骤没有可追踪的变量。')}</p>`;
  } else {
    content=group.map(m=>{
      const status=m.changed?summaryFor(m).status:'unchanged';
      return `<button class="pick ${m.id===n.id?'selected':''}" data-act="method" data-id="${h(m.id)}" title="${h(labelNode(m))}">
        ${icon(glyph(m),15)}<b class="clip">${h(methodTitle(m))}</b><span class="spacer"></span>
        ${badge(status)}<em>L${m.line}</em>${icon('next',13)}</button>`;
    }).join('');
  }
  const count=S.incoming.get(n.id)?.length||0;
  inspector.innerHTML=`<div class="inspect-heading">
    ${vars?actionButton('methods','left',lang('Methods','方法')):icon('layers',17)}
    <strong class="clip">${h(vars?methodTitle(n):leaf(n.path))}</strong>
    <span class="spacer"></span>${actionButton('dismiss','close',tr('关闭'))}</div>
    <div class="inspect-body">
      <div class="inspect-caption">${vars?lang('Variables · select to track','变量 · 点击加入追踪'):lang('Methods in this change','本次涉及的方法')}
      ${count?`<button class="caller-button" data-act="callers">${amount(count,'caller','个调用方')}</button>`:''}</div>
      ${content}
    </div>`;
  inspector.hidden=false;
  locateInspector();
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const target=vars?inspector.querySelector('.inspect-body'):inspector;
    target.animate([{opacity:0,transform:vars?'translateX(12px)':'translateY(8px) scale(.98)'},{opacity:1,transform:'none'}],
      {duration:210,easing:'cubic-bezier(.18,.8,.22,1)'});
  }
}
function inspectAction(act,el) {
  if (act==='dismiss') { hideInspector();return; }
  if (act==='methods') { inspectNode();return; }
  if (act==='method') {
    const id=el.dataset.id;
    const target=S.index.get(id);
    if (!target) return;
    if (S.scope && S.scope.path===target.path && target.changed) chooseFile(target.path,id,S.active);
    else goNode(id);
    if (S.full) toggleDrawer(true);
    inspectNode('variables');
  } else if (act==='track') {
    const n=S.index.get(S.selected);
    const name=el.dataset.name;
    hideInspector();
    track(n,name);
    if (S.full) toggleDrawer(true);
  }
}
document.addEventListener('pointerdown',e=>{
  if (!inspector.hidden && !inspector.contains(e.target)) hideInspector();
},true);
document.addEventListener('keydown',e=>{
  if (e.key==='Escape' && !inspector.hidden) {
    e.preventDefault();
    e.stopImmediatePropagation();
    hideInspector();
  }
},true);
new ResizeObserver(locateInspector).observe(view);
