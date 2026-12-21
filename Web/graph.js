'use strict';
const view = $('#viewport');
const scene = $('#scene');
const camera = { x:0, y:0, k:1, w:0, h:0, points:new Map(), auto:true };
const nodeWidth = 226, nodeHeight = 78;
function findEntry(target) {
  const seen=new Set([target]);
  for(const id of seen) {
    if (id===S.active) return S.index.get(id);
    for (const e of S.incoming.get(id)||[]) seen.add(e.from);
  }
  return S.entries.find(n=>seen.has(n.id)) || S.index.get(target);
}
function chooseEntry(id, focus, asFile=false) {
  S.entryIDs = new Set(S.graph.entries);
  S.active = id;
  const layer = new Map(), queue = [], prev = new Map();
  if (id) { layer.set(id,0); queue.push(id); }
  for (const from of queue) {
    for (const e of S.out.get(from)||[]) {
      if (layer.has(e.to)) continue;
      layer.set(e.to,layer.get(from)+1);
      prev.set(e.to,from);
      queue.push(e.to);
    }
  }
  S.selected = layer.has(focus) ? focus : queue.find(key=>S.index.get(key).changed) ?? id;
  S.tab = initialTab(S.selected,asFile);
  // Bound DOM work on very broad graphs. Preserve a path to any searched node.
  const display = new Set(queue.slice(0,160));
  let path = S.selected;
  while (path && !display.has(path) && display.size < 400) { display.add(path); path=prev.get(path); }
  const visible=queue.filter(key=>display.has(key));
  S.visible=new Set(visible);
  const count=queue.filter(key=>S.index.get(key).changed).length;
  $('#graphhead').innerHTML = `<h2>调用链路</h2><span>${queue.length} 个节点 · ${count} 处改动</span><span class="spacer"></span>${visible.length<queue.length?`<span class="warn">显示 ${visible.length} 个节点</span>`:''}`;
  $('#empty').hidden=!!id;
  $('#legend').hidden=$('#zoom').hidden=!id;
  if (!id) {
    scene.innerHTML='';
    $('#empty').innerHTML = `${icon('branch',34)}<h3>没有检测到改动</h3><p>可以切换比较基准或包含工作区后再试。</p><button data-act="base">选择比较基准</button>`;
  } else {
    layout(visible,layer);
    fitGraph();
    focusNode();
  }
  sidebar();
  detail();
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
    cards.push(`<button type="button" class="node ${n.changed?'edited':''} ${n.route?'api':''}" data-act="node" data-id="${h(id)}" style="left:${x-nodeWidth/2}px;top:${y}px;width:${nodeWidth}px;height:${nodeHeight}px" title="${h(nodeTitle(n)+' · '+n.path+':'+n.line)}">
      <span class="node-title">${n.route?routeLabel(n):`<span class="node-icon">${icon(glyph(n),16)}</span><strong class="clip">${h(nodeTitle(n))}</strong>`}</span>
      <span class="node-sub"><span class="clip">${h(n.kind==='file'?dir(n.path)||'根目录':leaf(n.path))}</span>${n.changed?stats(n):`<span class="line">L${n.line}</span>`}</span>
    </button>`);
  }));
  const wires=[];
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
      const color=S.index.get(edge.to).changed?'green':'gray';
      wires.push(`<path d="${d}" class="wire ${color}" marker-end="url(#${color})" ${edge.kind==='import'?'stroke-dasharray="5 4"':''}/><circle class="port ${color}" cx="${a.x}" cy="${start}" r="3.6"/>`);
    }
  }
  scene.innerHTML = `<svg class="wires" width="${camera.w}" height="${camera.h}"><defs>
    ${['green','gray'].map((c,i)=>`<marker id="${c}" viewBox="0 0 9 9" refX="4.5" refY="4.5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0L9 4.5L0 9Z" fill="${i?'#9eadb7':'#35a18a'}"/></marker>`).join('')}</defs>${wires.join('')}</svg>${cards.join('')}`;
}
function move() {
  scene.style.transform = `translate(${camera.x}px,${camera.y}px) scale(${camera.k})`;
  $('#scale').textContent = Math.round(camera.k*100)+'%';
  view.style.backgroundPosition = `${camera.x}px ${camera.y}px`;
}
function fitGraph() {
  if (!S.active) return;
  const w=view.clientWidth,h=view.clientHeight-48;
  camera.k=Math.max(.42,Math.min(1.08,(w-44)/camera.w,(h-42)/camera.h));
  camera.x=(w-camera.w*camera.k)/2;
  camera.y=Math.max(24,(h-camera.h*camera.k)/2);
  camera.auto=true;
  move();
}
function focusNode() {
  for (const card of scene.querySelectorAll('.node')) {
    card.classList.toggle('chosen',card.dataset.id===S.selected);
  }
  const p=camera.points.get(S.selected);
  if (!p) return;
  const x=camera.x+p.x*camera.k, y=camera.y+(p.y+nodeHeight/2)*camera.k;
  const w=view.clientWidth, ht=view.clientHeight-48;
  if (x<0 || x>w || y<0 || y>ht) {
    camera.x+=w/2-x;
    camera.y+=ht/2-y;
    move();
  }
}
function zoom(ratio,x=view.clientWidth/2,y=view.clientHeight/2) {
  const next=Math.max(.18, Math.min(2.3,camera.k*ratio));
  camera.x=x-(x-camera.x)*next/camera.k;
  camera.y=y-(y-camera.y)*next/camera.k;
  camera.k=next;
  camera.auto=false;
  move();
}
$('#zoom').innerHTML=actionButton('minus','minus','缩小')+'<button id="scale" data-act="reset" title="原始大小"></button>'+actionButton('plus','plus','放大')+'<i class="rule"></i>'+actionButton('fit','fit','适应画布');
let drag;
view.onpointerdown=e=>{
  if(e.button || e.target.closest('button,#zoom')) return;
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
  e.preventDefault();
  const r=view.getBoundingClientRect();
  if(e.ctrlKey||e.metaKey) zoom(Math.exp(-e.deltaY*.012),e.clientX-r.x,e.clientY-r.y);
  else { camera.auto=false; camera.x-=e.deltaX; camera.y-=e.deltaY; move(); }
};
let lastScale;
view.addEventListener('gesturestart',e=>{e.preventDefault();lastScale=1;});
view.addEventListener('gesturechange',e=>{e.preventDefault();zoom(e.scale/lastScale);lastScale=e.scale;});
new ResizeObserver(()=>{if(camera.auto&&!$('#desk').hidden)fitGraph();}).observe(view);
$('#split').onpointerdown=e=>{
  $('#split').setPointerCapture(e.pointerId);
  $('#split').onpointermove=e=>{
    document.documentElement.style.setProperty('--detail',Math.min(window.innerWidth*.56,Math.max(310,window.innerWidth-e.clientX))+'px');
  };
};
$('#split').onlostpointercapture=()=>{ $('#split').onpointermove=null; };
