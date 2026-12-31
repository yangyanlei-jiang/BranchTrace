'use strict';
const view = $('#viewport');
const scene = $('#scene');
const camera = { x:0, y:0, k:1, w:0, h:0, points:new Map(), auto:true };
const nodeWidth = 226, nodeHeight = 78;
function edgeDescription(kind) {
  return tr(({dispatch:'版本推断',import:'文件引用',pipeline:'管道',constant:'常量引用'})[kind]||'调用');
}

// Breadth-first reverse search retains alternative callers and handles cycles.
// File-level changes such as imports are not edges to every method in the file.
function callers(targets) {
  const distances = new Map(targets.map(n=>[n.id,0]));
  for (const [id,d] of distances) {
    for (const e of S.incoming.get(id)||[]) {
      if (!distances.has(e.from)) distances.set(e.from,d+1);
    }
  }
  const rank = n => n.route ? 0 : S.out.has(n.id) ? 1 : n.kind==='file' ? 3 : 2;
  const roots = S.entries.filter(n=>distances.has(n.id)).sort((a,b)=>
    rank(a)-rank(b) || distances.get(a.id)-distances.get(b.id));
  return {distances, roots};
}
function findEntry(id) {
  const node=S.index.get(id);
  const {roots}=callers([node]);
  return roots.find(n=>n.id===S.active) || roots[0] || node;
}
function chooseFile(path, method='', entry='') {
  const edits = S.graph.nodes.filter(n=>n.path===path && n.changed);
  if (!edits.length) return;
  const target = edits.find(n=>n.id===method);
  const {distances, roots} = callers(target?[target]:edits);
  const root=roots.find(n=>n.id===entry) || roots[0] || target || edits[0];
  const scope={path,edits,roots,method:target?.id||'',distances};
  chooseEntry(root.id, target?.id, !target, scope);
}
function renderScope() {
  const scope = S.scope;
  const bar=$('#scopebar');
  bar.hidden=!scope;
  if (!scope) { bar.replaceChildren(); return; }
  const description = node=>node.kind==='file' ? tr('方法外改动') : methodTitle(node);
  const label = node=>node.route||leaf(node.path)+' · '+description(node);
  const option = (n,title,on)=>`<option value="${h(n.id)}" ${on?'selected':''}>${h(title)}</option>`;
  const routeOptions=scope.roots.map(n=>option(n,label(n),n.id===S.active)).join('');
  const methodOptions=scope.edits.map(n=>option(n,description(n)+' · +'+n.additions+' −'+n.deletions,n.id===scope.method)).join('');
  const numMethods=scope.edits.filter(n=>n.kind!=='file').length;
  const hasConstants=scope.edits.some(n=>n.kind==='constant');
  bar.innerHTML=`<label title="${h(label(S.index.get(S.active)))}">${icon('branch',15)}
    <select id="fileEntry" aria-label="${tr('选择关联入口')}" ${scope.roots.length<2?'disabled':''}>${routeOptions}</select>
    ${scope.roots.length>1?`<b>${scope.roots.length}</b>`:''}</label>
    ${numMethods?`<label title="${h(scope.path)}">${icon('code',15)}
      <select id="fileMethod" aria-label="${tr(hasConstants?'选择改动项':'选择改动方法')}"><option value="">${tr(hasConstants?'全部变更':'全部方法')} (${numMethods})</option>${methodOptions}</select></label>`:''}`;
}
function graphChrome() {
  const {count,total,visible} = S.summary;
  const single=total===1 && !S.out.has(S.active);
  const summary = single?tr('未找到调用关系'):amount(total,'node','个节点')+' · '+amount(count,'change','处改动');
  $('#graphhead').innerHTML = `<h2>${tr('调用链路')}</h2><span class="clip" title="${summary}">${summary}</span>
    <span class="spacer"></span>${visible<total?`<span class="warn">${visible} / ${total}</span>`:''}
    ${S.full?languageButton()+actionButton('drawer','panel',tr(S.drawer?'收起代码':'查看代码')):''}
    ${!S.full||S.drawer?actionButton('swapPanes','swap',lang('Swap call graph and code details','交换调用链路和代码详情的位置')):''}
    ${actionButton('full',S.full?'shrink':'expand',tr(S.full?'退出全屏':'全屏'))}`;
  $('#legend').innerHTML=`<i></i>${tr('有改动')} <i></i>${tr('未改动')}`;
  const offerSwap = S.data.baseAhead;
  $('#empty').innerHTML = `${icon('branch',34)}<h3>${tr('没有检测到改动')}</h3><p>${tr(offerSwap?'左侧分支自共同祖先以来没有改动。试试交换左右分支。':'可以切换比较基准或包含工作区后再试。')}</p><button data-act="${offerSwap?'swap':'base'}">${tr(offerSwap?'交换左右分支':'选择比较基准')}</button>`;
  if (S.full && !total) $('#empty').querySelector('button').hidden=true;
  renderScope();
}
function chooseEntry(id, focus, asFile=false, scope=null) {
  S.scope=scope;
  S.entryIDs = new Set(S.graph.entries);
  S.active = id;
  const layer = new Map(), queue = [], prev = new Map();
  // Keep unchanged declarations searchable without filling each call graph
  // with every constant used by its methods. Reveal the path on demand.
  const reveal = new Set();
  if (S.index.get(focus)?.contextOnly) reveal.add(focus);
  for (const watch of watches) if (watch.key != null) {
    for (const key of watch.byNode.keys()) if (S.index.get(key)?.contextOnly) reveal.add(key);
  }
  for (const key of reveal) {
    for (const e of S.incoming.get(key)||[]) if (S.index.get(e.from)?.contextOnly) reveal.add(e.from);
  }
  if (id) { layer.set(id,0); queue.push(id); }
  for (const from of queue) {
    for (const e of S.out.get(from)||[]) {
      if (layer.has(e.to)) continue;
      if (S.index.get(e.to)?.contextOnly && !reveal.has(e.to)) continue;
      // In a file trace show only paths to the selected edits, plus local
      // callees. An entry that starts at the selected edit keeps its callees.
      if (scope && !scope.distances.has(e.to) && scope.distances.get(id)!==0) continue;
      layer.set(e.to,layer.get(from)+1);
      prev.set(e.to,from);
      queue.push(e.to);
    }
  }
  const firstChange = queue.find(key=>{
    const n=S.index.get(key);
    return n.changed && (!scope || scope.path===n.path);
  });
  S.selected = layer.has(focus) ? focus : firstChange ?? id;
  S.tab = initialTab(S.selected,asFile);
  const display = new Set(queue.slice(0,160));
  let path = S.selected;
  while (path && !display.has(path) && display.size < 400) { display.add(path); path=prev.get(path); }
  const visible=queue.filter(key=>display.has(key));
  S.visible=new Set(visible);
  S.summary={count:queue.filter(key=>S.index.get(key).changed).length,total:queue.length,visible:visible.length};
  graphChrome();
  $('#empty').hidden=!!id;
  $('#legend').hidden=$('#zoom').hidden=!id;
  if (!id) scene.replaceChildren();
  else {
    layout(visible,layer);
    fitGraph();
    focusNode();
  }
  sidebar();
  detail();
}
function toggleDrawer(value=!S.drawer) {
  S.drawer=!!value;
  $('#desk').classList.toggle('drawer',S.drawer);
  graphChrome();
  camera.auto=true;
}
function setFull(value,notify=true) {
  if (!!S.full===value || $('#desk').hidden) return;
  S.full=value;
  $('#desk').classList.toggle('fullscreen',value);
  toggleDrawer(false);
  detail(page);
  fitGraph();
  if (notify) send('fullscreen',{value});
}
document.addEventListener('keydown',e=>{
  if (e.key==='Escape' && (S.codeFull || S.full) && !document.querySelector('dialog[open]')) {
    e.preventDefault();
    if (S.codeFull) setCodeFull(false);
    else setFull(false);
  }
});
function zoomControls() {
  $('#zoom').innerHTML=actionButton('minus','minus',tr('缩小'))+
    `<button id="scale" data-act="reset" title="${tr('原始大小')}">${Math.round(camera.k*100)}%</button>`+
    actionButton('plus','plus',tr('放大'))+'<i class="rule"></i>'+actionButton('fit','fit',tr('适应画布'));
}
function initialTab(id, asFile) {
  const node = S.index.get(id);
  if (asFile || (node?.changed && node.kind==='file')) return 'file';
  return node?.changed ? 'diff' : 'source';
}
function goNode(id, asFile=false) {
  if (!S.index.has(id)) return;
  if (!S.visible.has(id)) { chooseEntry(findEntry(id).id,id,asFile); return; }
  S.selected=id;
  S.tab=initialTab(id,asFile);
  focusNode();
  sidebar();
  detail();
}
// The whole graph lives in SVG user space. Never scale a composited HTML layer.
function graphSubtitle(n) {
  if (n.kind==='file') return dir(n.path)||tr('根目录');
  const prefix=n.kind==='constant'?tr('常量'):n.route && n.kind==='controller'?methodTitle(n):'';
  return (prefix?prefix+' · ':'')+leaf(n.path);
}
function graphCard(n,x,y) {
  const route=n.route?.match(/^(\S+) (.+)$/);
  const verb=route?.[1], width=verb?Math.min(80,Math.ceil(verb.length*7+12)):23;
  const iconBox=verb
    ? `<g class="node-verb ${verb==='GET'?'get':''}"><rect width="${width}" height="22" rx="5"/>
        <text data-limit="${width-6}" text-anchor="middle" x="${width/2}" y="15">${h(verb)}</text></g>`
    : `<g class="node-icon"><rect width="23" height="23" rx="6"/><g transform="translate(3.5 3.5)">${icon(glyph(n),16)}</g></g>`;
  const title=nodeTitle(n)+' · '+(n.route && n.kind==='controller'?methodTitle(n)+' · ':'')+n.path+':'+n.line;
  const stats=n.changed
    ? `<tspan fill="#066e50">+${h(n.additions||0)}</tspan><tspan dx="6" fill="#b13b46">−${h(n.deletions||0)}</tspan>`
    : 'L'+h(n.line);
  return `<g class="node ${n.changed?'edited':''} ${n.route?'api':''}" role="button" tabindex="0"
      data-act="node" data-id="${h(n.id)}" aria-label="${h(title)}" transform="translate(${x-nodeWidth/2} ${y})">
    <title>${h(title)}</title>
    <rect class="node-ring" width="${nodeWidth}" height="${nodeHeight}" rx="12"/>
    <rect class="node-body" width="${nodeWidth}" height="${nodeHeight}" rx="12"/>
    <g transform="translate(14 14)">${iconBox}</g>
    <text class="node-title" x="${22+width}" y="30" data-limit="${nodeWidth-36-width}">${h(route?.[2]||nodeTitle(n))}</text>
    <text class="node-sub" x="14" y="60" data-limit="auto">${h(graphSubtitle(n))}</text>
    <text class="node-stat" text-anchor="end" x="${nodeWidth-14}" y="60">${stats}</text>
  </g>`;
}
// Measure once per layout, in graph units. Zoom and pan never rebuild labels.
function fitGraphLabels(selector) {
  const replacements=[];
  for (const el of scene.querySelectorAll(selector)) {
    const limit=el.dataset.limit==='auto'
      ? nodeWidth-36-el.nextElementSibling.getComputedTextLength() : Number(el.dataset.limit);
    if (el.getComputedTextLength()<=limit) continue;
    const text=el.textContent;
    let lo=0, hi=el.getNumberOfChars();
    while (lo+1<hi) {
      const mid=(lo+hi)>>1;
      if (el.getSubStringLength(0,mid)+14<=limit) lo=mid;
      else hi=mid;
    }
    replacements.push([el,text.slice(0,lo).replace(/[\uD800-\uDBFF]$/,'')+'…']);
  }
  for (const [el,value] of replacements) el.textContent=value;
}
function layout(visible,layer) {
  const levels = new Map();
  for(const id of visible) {
    const level = layer.get(id);
    if (!levels.has(level)) levels.set(level,[]);
    levels.get(level).push(id);
  }
  const rows=[...levels.values()];
  const horizontal=nodeWidth+26, vertical=nodeHeight+57;
  camera.w=Math.max(...rows.map(r=>r?.length||0))*horizontal-26;
  camera.h=rows.length*vertical-57;
  camera.points.clear();
  const cards = [];
  rows.forEach((ids,i)=>ids.forEach((id,j)=>{
    const n = S.index.get(id);
    const x = camera.w/2+(j-(ids.length-1)/2)*horizontal, y=i*vertical;
    camera.points.set(id,{x,y});
    cards.push(graphCard(n,x,y));
  }));
  const wires=[], labelled=new Set();
  for (const from of visible) {
    const a=camera.points.get(from);
    for (const edge of S.out.get(from)||[]) {
      const b=camera.points.get(edge.to);
      if (!b) continue;
      const start=a.y+nodeHeight;
      let d;
      if (b.y>start && b.y-start<=60) {
        const mid=start+(b.y-start)*.5;
        d=`M${a.x} ${start} C${a.x} ${mid+12} ${b.x} ${mid-12} ${b.x} ${b.y-5}`;
      } else {
        const side=a.x>=b.x ? 1 : -1;
        const via=a.x+side*(nodeWidth/2+13);
        d=`M${a.x} ${start} Q${a.x} ${start+19} ${a.x+side*20} ${start+19} H${via} V${b.y-22} H${b.x-side*16} Q${b.x} ${b.y-22} ${b.x} ${b.y-5}`;
      }
      const color=edge.kind==='dispatch'?'amber':S.index.get(edge.to).changed?'green':'gray';
      const pattern=edge.kind==='dispatch'?'8 4':edge.kind==='import'?'3 4':edge.kind==='constant'?'5 3 1 3':'';
      if (['dispatch','pipeline','constant'].includes(edge.kind) && !labelled.has(edge.to)) {
        labelled.add(edge.to);
        const label=edgeDescription(edge.kind);
        const x=b.x+9, y=b.y-42;
        wires.push(`<text x="${x}" y="${y}" class="edge-name ${edge.kind}">${label}</text>`);
      }
      wires.push(`<path data-to="${h(edge.to)}" d="${d}" class="wire ${color}" marker-end="url(#${color})" ${pattern?`stroke-dasharray="${pattern}"`:''}/><circle class="port ${color}" cx="${a.x}" cy="${start}" r="3.6"/>`);
    }
  }
  scene.innerHTML = `<defs>
    ${['green','gray','amber'].map((c,i)=>`<marker id="${c}" viewBox="0 0 9 9" refX="4.5" refY="4.5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0L9 4.5L0 9Z" fill="${i===2?'#be7b21':i?'#9eadb7':'#35a18a'}"/></marker>`).join('')}</defs>
    <g class="wires">${wires.join('')}</g>${cards.join('')}`;
  // A file switch can rebuild the graph while its SVG is hidden.
  if (S.codeFull) camera.auto=true;
  else fitGraphLabels('[data-limit]');
}
function move() {
  // Keep text aligned to physical pixels without rounding accumulated pan input.
  const dpr=window.devicePixelRatio||1;
  const x=Math.round(camera.x*dpr)/dpr, y=Math.round(camera.y*dpr)/dpr;
  const w=view.clientWidth, h=view.clientHeight, k=camera.k;
  if (w && h) scene.setAttribute('viewBox', `${-x/k} ${-y/k} ${w/k} ${h/k}`);
  $('#scale').textContent = Math.round(camera.k*100)+'%';
  view.style.backgroundPosition = `${x}px ${y}px`;
}
function fitGraph() {
  if (!S.active || S.codeFull) return;
  const w=view.clientWidth,h=view.clientHeight-48;
  camera.k=Math.max(.55,Math.min(1,(w-44)/camera.w,(h-42)/camera.h));
  camera.x=(w-camera.w*camera.k)/2;
  camera.y=Math.max(24,(h-camera.h*camera.k)/2);
  camera.auto=true;
  move();
}
function focusNode() {
  markGraph();
  for (const card of scene.querySelectorAll('.node')) {
    card.classList.toggle('chosen',card.dataset.id===S.selected);
  }
  const p=camera.points.get(S.selected);
  if (!p || S.codeFull) return;
  const x=camera.x+p.x*camera.k, y=camera.y+(p.y+nodeHeight/2)*camera.k;
  const w=view.clientWidth, ht=view.clientHeight-48;
  if (x<0 || x>w || y<0 || y>ht) {
    camera.x+=w/2-x;
    camera.y+=ht/2-y;
    move();
  }
}
function zoom(ratio,x=view.clientWidth/2,y=view.clientHeight/2) {
  const next=Math.max(.18, Math.min(4,camera.k*ratio));
  camera.x=x-(x-camera.x)*next/camera.k;
  camera.y=y-(y-camera.y)*next/camera.k;
  camera.k=next;
  camera.auto=false;
  move();
}
let drag;
view.onpointerdown=e=>{
  if(e.button || e.target.closest('button,.node,#zoom')) return;
  view.setPointerCapture(e.pointerId);
  drag={x:e.clientX-camera.x,y:e.clientY-camera.y};
  view.classList.add('drag');
};
view.onpointermove=e=>{
  if (!drag) return;
  camera.auto=false;
  camera.x=e.clientX-drag.x;
  camera.y=e.clientY-drag.y;
  move();
};
view.onlostpointercapture=view.onpointerup=view.onpointercancel=()=>{drag=null;view.classList.remove('drag');};
view.onwheel=e=>{
  hideInspector();
  e.preventDefault();
  const r=view.getBoundingClientRect();
  if(e.ctrlKey||e.metaKey) zoom(Math.exp(-e.deltaY*.012),e.clientX-r.x,e.clientY-r.y);
  else { camera.auto=false; camera.x-=e.deltaX; camera.y-=e.deltaY; move(); }
};
let lastScale;
view.addEventListener('gesturestart',e=>{e.preventDefault();lastScale=1;});
view.addEventListener('gesturechange',e=>{e.preventDefault();zoom(e.scale/lastScale);lastScale=e.scale;});
scene.addEventListener('keydown',e=>{
  if (!e.target.matches('.node') || !['Enter',' '].includes(e.key)) return;
  e.preventDefault();
  if (!e.repeat) action('node',e.target);
});
new ResizeObserver(()=>{
  if ($('#desk').hidden || !S.active) return;
  if (camera.auto) fitGraph();
  else move();
}).observe(view);
$('#split').onpointerdown=e=>{
  $('#split').setPointerCapture(e.pointerId);
  $('#split').onpointermove=e=>{
    document.documentElement.style.setProperty('--detail',Math.min(window.innerWidth*.56,Math.max(310,window.innerWidth-e.clientX))+'px');
  };
};
$('#split').onlostpointercapture=()=>{ $('#split').onpointermove=null; };
