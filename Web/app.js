'use strict';
const send = (action, data={}) => window.webkit?.messageHandlers?.branchtrace?.postMessage({action, ...data});
const S = {
  recent: [], plugins: [], data: null, graph: null, index: new Map(), files: new Map(),
  changed: [], out: new Map(), incoming: new Map(), entries: [], mode:'entries',
  active: null, selected: null, tab:'diff', wrap: true, demo: false, busy: false
};
function welcome() {
  $('#desk').hidden = true;
  $('#home').hidden = false;
  $('#home').innerHTML = `
    <header><div class="brand">${logo}BranchTrace</div><span class="spacer"></span>
      <button data-act="help" class="quiet">${icon('help')}使用说明</button></header>
    <div class="welcome">
      <section class="intro">
        <div class="eyebrow">${icon('branch',18)} GIT 分支分析</div>
        <h1>从接口出发，<br>看清每一步改动。</h1>
        <p>关联本地仓库，将当前分支的代码改动串成调用链。<br>点击任意节点，查看对应的源码和差异。</p>
        <div class="actions"><button class="primary" data-act="choose">${icon('folder',18)}关联 Git 仓库 <kbd>⌘O</kbd></button>
          <button data-act="example">体验示例 ${icon('right')}</button></div>
        <div id="recent"></div>
      </section>
      <section id="preview" class="dots">
        <div class="preview-content">
          <div class="tile start" data-example="route"><span class="verb">POST</span> /api/orders</div>
          <div class="twig"></div>
          <div class="tile" data-example="store">${icon('box',19)}OrderController <em>→</em> store()</div>
          <div class="twig"></div>
          <div class="sample" data-example="create">
            <div class="tile">${icon('code',20)}OrderService <em>→</em> create() ${stats({additions:7,deletions:1})}</div>
            <div class="code-demo"><div>   $sum = $cart-&gt;subtotal();</div><div class="del">−  return $cart-&gt;checkout($sum);</div><div class="add">+  $off = CouponService::discount(…)&#59;</div><div class="add">+  StockService::reserve($cart);</div></div>
          </div>
          <svg class="fork" width="204" height="55" viewBox="0 0 204 55" fill="none"><path stroke="#4baf96" stroke-width="1.6" d="M102 0V14Q102 26 90 26H14Q2 26 2 38V55M102 14Q102 26 114 26H190Q202 26 202 38V55"/><circle fill="#069572" cx="102" cy="26" r="4"/></svg>
          <div class="leaves"><div class="tile" data-example="discount">${icon('code')} discount()</div><div class="tile" data-example="reserve">${icon('code')} reserve()</div></div>
        </div>
      </section>
    </div>
    <footer><span>${icon('lock',14)}本地只读分析</span><span class="spacer"></span><button data-act="plugins">${icon('plug',14)}语言插件</button><span>v0.1.0</span></footer>`;
  recentList();
}
function recentList() {
  $('#recent').innerHTML = S.recent.length ? `<div class="recent-head">最近打开 <button data-act="clear">清空记录</button></div>${S.recent.map((p,i) => `<button class="recent-row" title="${h(p)}" data-act="recent" data-index="${i}">${icon('folder')}<strong class="clip">${h(leaf(p))}</strong><span class="clip">${h(dir(p))}</span>${icon('next',14)}</button>`).join('')}` : `<div class="compat">${icon('plug',15)} PHP / Laravel &nbsp;·&nbsp; JavaScript &nbsp;·&nbsp; TypeScript &nbsp;·&nbsp; Vue</div>`;
}
function busy(message='') {
  S.busy = !!message;
  $('#busy').hidden = !message;
  $('#progress').textContent = message;
}
function failure(message) {
  busy();
  dialog('暂时无法完成分析', `<p>${h(message)}</p><div class="actions"><button class="primary" data-act="choose">重新选择仓库</button><button data-act="close">关闭</button></div>`);
}
let worker, analyzing, timer, engine;
function startEngine(source) {
  engine = source;
  const bridge = `
    self.onmessage = event => {
      try { self.postMessage({graph: analyzeTrace(event.data)}); }
      catch(error) { self.postMessage({error: error.message}); }
    };
    self.postMessage({plugins: BranchTrace.plugins(), extensions: BranchTrace.extensions()});`;
  const url = URL.createObjectURL(new Blob([source, '\n;', bridge], {type:'text/javascript'}));
  worker = new Worker(url);
  URL.revokeObjectURL(url);
  worker.onmessage = ({data}) => {
    if (data.plugins) {
      S.plugins = data.plugins;
      send('extensions',{names:data.extensions});
      if (!analyzing) busy();
    } else {
      clearTimeout(timer);
      const input = analyzing;
      analyzing = null;
      if (data.error) return fileFallback(input, data.error);
      display(input, data.graph);
    }
  };
  worker.onerror = e => {
    clearTimeout(timer);
    if (analyzing) {
      const input = analyzing;
      analyzing = null;
      fileFallback(input, e.message);
    } else failure('语言插件未能初始化。' + e.message);
  };
}
function fileFallback(input, reason) {
  const nodes = input.data.files.filter(f=>f.changed).map(f=>({
    id:f.path, path:f.path, kind:'file', name:leaf(f.path), line:1, changed:true,
    additions:f.additions, deletions:f.deletions, hunks:[]
  }));
  display(input, {nodes, entries:nodes.map(n=>n.id), edges:[], warnings:['已退回文件视图。' + reason]});
  S.mode = 'files';
  sidebar();
}
function analyze(data, demo=false, exampleNode) {
  busy('正在追溯调用链…');
  analyzing = {data,demo,exampleNode};
  worker.postMessage(data);
  timer = setTimeout(()=>{
    worker.terminate();
    const input = analyzing;
    analyzing = null;
    fileFallback(input, '分析超过 25 秒。');
    startEngine(engine);
  },25000);
}

function display({data,demo,exampleNode},graph) {
  const preserve = !$('#desk').hidden && S.demo===demo && S.data?.root === data.root;
  const prior = preserve && S.index.get(S.selected);
  S.demo = demo;
  S.data = data;
  S.graph = graph;
  S.index = new Map(graph.nodes.map(n=>[n.id,n]));
  S.files = new Map(data.files.map(f=>[f.path,f]));
  S.changed = data.files.filter(f=>f.changed);
  S.out = new Map();
  S.incoming = new Map();
  for (const edge of graph.edges) {
    if (!S.out.has(edge.from)) S.out.set(edge.from,[]);
    if (!S.incoming.has(edge.to)) S.incoming.set(edge.to,[]);
    S.out.get(edge.from).push(edge);
    S.incoming.get(edge.to).push(edge);
  }
  S.entries = graph.entries.map(id=>S.index.get(id));
  const weight = n => n.route ? 0 : S.out.has(n.id) ? 1 : 2;
  S.entries.sort((a,b)=>weight(a)-weight(b) || (demo ? Number(b.route==='POST /api/orders')-Number(a.route==='POST /api/orders') : 0));
  S.warnings = [...new Set([...data.warnings,...graph.warnings])];
  if (!preserve) { S.mode='entries'; $('#search').value=''; }
  $('#home').hidden=true;
  $('#desk').hidden=false;
  busy();
  toolbar();
  const selection = exampleNode
    ? graph.nodes.find(n=>exampleNode==='route' ? n.route==='POST /api/orders' : n.name===exampleNode)
    : prior && graph.nodes.find(n=>n.path===prior.path && n.name===prior.name);
  const first = selection ? findEntry(selection.id) : S.entries[0];
  chooseEntry(first?.id, selection?.id);
}
function toolbar() {
  const d = S.data;
  const sum = S.changed.reduce((a,f)=>({additions:a.additions+f.additions,deletions:a.deletions+f.deletions}), {additions:0,deletions:0});
  $('#toolbar').innerHTML = `
    <button class="brand" data-act="home" title="起始页 ⌘0">${logo}<span>BranchTrace</span></button>
    <i class="rule"></i>
    <button class="repo" data-act="home" title="${h(S.demo?'示例仓库':d.root)}">${icon('folder',17)}<strong class="clip">${h(d.name)}</strong>${S.demo?'<em>示例</em>':''}${icon('down',14)}</button>
    <div class="compare">
      <span class="branch" title="当前分支 ${h(d.branch)}">${icon('branch',15)}<b class="clip">${h(d.branch)}</b></span>
      ${icon('right',15)}
      <button title="比较基准 ${h(d.base)}" data-act="base" ${S.demo?'disabled':''}><span class="clip">${h(d.base)}</span>${S.demo?'':icon('down',13)}</button>
    </div>
    <span class="spacer"></span>
    ${S.demo ? `<button data-act="choose" class="primary">${icon('folder')}关联 Git 仓库</button>` :
    `<label class="working" title="包括暂存、未暂存及未跟踪文件的最终内容"><input type="checkbox" id="working" ${d.includeWorking?'checked':''}>包含工作区</label>
    ${actionButton('refresh','refresh','刷新分析 ⌘R')}${actionButton('choose','folder','打开其他仓库 ⌘O')}`}
    ${actionButton('help','help','使用说明')}
  `;
  $('#plugins').innerHTML = `${icon('plug')}语言插件 <span class="spacer"></span>${S.plugins.length} 个已加载 ${icon('next',14)}`;
  $('#status').innerHTML = `<span class="ok">${icon('check',14)}${S.demo?'示例仓库':'本地分析完成'}</span>
    <span>${S.changed.length} 个文件 ${stats(sum)}</span> <span>${S.entries.length} 个入口</span>
    ${S.warnings.length ? `<button class="warning" data-act="warnings">${icon('warn',14)}${S.warnings.length} 条提示</button>` : ''}
    <span class="spacer"></span><span title="共同祖先 → 当前提交" class="hash">${h(d.mergeBase || '空目录')} → ${h(d.head || '未提交')}</span><span>${icon('lock',12)}本地只读</span>`;
}
function refresh(base=S.data?.base,working=S.data?.includeWorking) {
  if (S.demo || !S.data || $('#desk').hidden || S.busy) return;
  send('refresh',{base,working});
}
function bases() {
  dialog('选择比较基准',`<p>从所选分支与当前分支的共同祖先开始比较。切换基准不会切换分支。</p>
    <input id="refFilter" type="search" placeholder="搜索本地或远程分支" autocomplete="off" spellcheck="false">
    <div id="refs"></div>`);
  function filter() {
    const q=$('#refFilter').value.toLowerCase();
    $('#refs').innerHTML = S.data.refs.map((ref,i)=>({ref,i})).filter(({ref})=>ref.toLowerCase().includes(q)).slice(0,300).map(({ref,i})=>
      `<button class="row" data-act="ref" data-index="${i}">${icon('branch',15)}<span class="clip">${h(ref)}</span>
      <small>${ref==='HEAD'?'当前提交':ref==='HEAD~1'?'上一次提交':ref===S.data.branch?'当前分支':''}</small>
      <span class="spacer"></span>${ref===S.data.base?icon('check'):''}</button>`).join('') || '<p>没有匹配的分支</p>';
  }
  $('#refFilter').oninput = filter;
  $('#refFilter').focus();
  filter();
}
function sidebar() {
  const byEntry=S.mode==='entries';
  $('#modes').innerHTML = `<button data-act="entries" class="${byEntry?'on':''}">入口 <em>${S.entries.length}</em></button>
    <button data-act="files" class="${!byEntry?'on':''}">文件 <em>${S.changed.length}</em></button>`;
  const q = $('#search').value.trim().toLowerCase();
  const matches = (n) => [n.path,n.name,n.route,n.owner].some(x=>x?.toLowerCase().includes(q));
  const group = (title,html) => html ? `<h4>${title}</h4>${html}` : '';
  const nodeRow = (n,act) => `<button class="item ${(act==='entry'?S.active:S.selected)===n.id?'current':''}" data-act="${act}" data-id="${h(n.id)}" title="${h(nodeTitle(n)+' · '+n.path)}">
    <strong>${n.route?routeLabel(n):icon(glyph(n),15)+`<span class="clip">${h(nodeTitle(n))}</span>`}</strong>
    <small class="clip">${h(n.kind==='file'?dir(n.path)||'仓库根目录':leaf(n.path)+' : '+n.line)}</small></button>`;
  const filtered = S.entries.filter(matches);
  const entries = filtered.slice(0,1000);
  const result = byEntry ? [
    group('接口入口',entries.filter(n=>n.route).map(n=>nodeRow(n,'entry')).join('')),
    group('函数与模块',entries.filter(n=>!n.route && S.out.has(n.id)).map(n=>nodeRow(n,'entry')).join('')),
    group('独立改动',entries.filter(n=>!n.route && !S.out.has(n.id)).map(n=>nodeRow(n,'entry')).join('')),
    q ? group('链路节点',S.graph.nodes.filter(n=>matches(n)&&!S.entryIDs.has(n.id)).slice(0,300).map(n=>nodeRow(n,'node')).join('')) : ''
  ].join('') : group('变更文件', S.changed.map((f,i)=>({f,i})).filter(({f})=>matches(f)).map(({f,i})=>`<button data-act="file" data-index="${i}" title="${h(f.path)}" class="item ${S.index.get(S.selected)?.path===f.path?'current':''}">
    <strong><em class="status ${f.status==='?'?'A':f.status}">${h(f.status)}</em><span class="clip">${h(leaf(f.path))}</span>${stats(f)}</strong>
    <small class="clip">${h(dir(f.path)||'仓库根目录')}</small></button>`).join(''));
  const cut = byEntry && filtered.length > entries.length ? '<div class="notice">显示前 1,000 个入口，请搜索以缩小范围。</div>' : '';
  $('#items').innerHTML = (result + cut) || `<div class="nothing">${q?'没有匹配结果':'暂无改动'}</div>`;
}
function guide() {
  dialog('使用 BranchTrace',`
    <h3>1　关联可信的本地仓库</h3><p>按 ⌘O 选择已克隆的 Git 仓库或其中的文件夹。应用只记录最近打开的目录，起始页可以清空记录。</p>
    <h3>2　确认比较范围</h3><p>顶部左侧是当前分支，右侧是比较基准。默认从共同祖先开始。选择 HEAD 并勾选「包含工作区」可单看未提交的内容。远程分支使用已有的本地记录。按 ⌘R 重新读取。</p>
    <h3>3　沿调用链查看差异</h3><p>从入口点进来，绿色代表有改动，灰色表示经过的未改动节点。虚线表示文件引用。点击节点可查看相关差异块、整个文件的差异或该段源码。源码中浅蓝色高亮标出调用行。按 ⌘F 搜索，拖动空白处平移，双指捏合缩放。</p>
    <h3>分析范围</h3><p>链路由语言插件静态推断，动态调用、依赖注入、已删除的调用和同名方法可能有遗漏或误判。文件列表保留未能关联的变更。示例数据只用于体验。</p>`);
}
function pluginList() {
  dialog('语言插件',`<p>仅加载随应用分发的插件。未匹配插件的改动仍可查看文件差异。</p>
    ${S.plugins.map(p=>`<div class="plugin"><b>${h(p.name)}</b><code>${h(p.extensions.map(e=>'.'+e).join('  '))}</code><span class="spacer"></span>${icon('check')}</div>`).join('')}
    <p>开发者可在源码的 Web/plugins 目录注册新语言，重新构建后生效。详见 PLUGINS.md。</p>`);
}
function action(act,el) {
  if (S.busy) return;
  if ($('#modal').open) $('#modal').close();
  const id=el?.dataset.id, i=Number(el?.dataset.index);
  switch(act) {
    case 'home': welcome(); break;
    case 'choose': send('choose'); break;
    case 'recent': send('recent',{index:i}); break;
    case 'clear': send('clear'); break;
    case 'example': analyze(exampleSnapshot(),true); break;
    case 'refresh': refresh(); break;
    case 'help': guide(); break;
    case 'plugins': pluginList(); break;
    case 'base': if(!S.demo) bases(); break;
    case 'ref': refresh(S.data.refs[i]); break;
    case 'warnings': dialog('分析提示', S.warnings.map(w=>`<p>${h(w)}</p>`).join('')); break;
    case 'search': if(!$('#desk').hidden){ $('#search').focus(); $('#search').select(); } break;
    case 'entries': case 'files': S.mode=act; sidebar(); break;
    case 'entry': chooseEntry(id); break;
    case 'node': goNode(id); break;
    case 'file': {
      const f=S.changed[i], n=S.graph.nodes.find(n=>n.path===f.path&&n.changed);
      if(n) goNode(n.id,true);
      break;
    }
    case 'plus': zoom(1.15); break;
    case 'minus': zoom(1/1.15); break;
    case 'fit': fitGraph(); break;
    case 'reset': zoom(1/camera.k); break;
    case 'wrap': S.wrap=!S.wrap; detail(page); break;
    case 'fileTab': case 'diff': case 'source': S.tab=act==='fileTab'?'file':act;detail();break;
    case 'prev': detail(page-500);break;
    case 'more': detail(page+500);break;
    case 'reveal': send('reveal',{path:S.index.get(S.selected).path});break;
    case 'copy': {
      const n=S.index.get(S.selected);
      send('copy',{value:n.path+(S.tab==='file'?'':':'+n.line)});
      toast('已复制路径');
      break;
    }
  }
}
document.addEventListener('click', e=>{
  const example=e.target.closest('[data-example]');
  if (example && !S.busy) return analyze(exampleSnapshot(),true,example.dataset.example);
  const el=e.target.closest('button[data-act]');
  if(el) action(el.dataset.act,el);
  else if(e.target===$('#modal')) {
    const r=e.target.getBoundingClientRect();
    if (e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom) e.target.close();
  }
});
document.addEventListener('change',e=>{
  if (e.target.id==='working') {
    refresh(S.data.base,e.target.checked);
    e.target.checked=S.data.includeWorking;
  }
});
$('#magnifier').innerHTML=icon('search',15);
$('#search').oninput=sidebar;
window.hostEvent=(event,payload)=>{
  switch(event) {
    case 'init': S.recent=payload.recent; recentList(); startEngine(payload.engine); break;
    case 'recent': S.recent=payload; recentList(); break;
    case 'loading': busy('正在读取 Git 差异…');break;
    case 'snapshot': analyze(payload);break;
    case 'error': failure(payload); break;
    default: action(event);
  }
};
welcome();
busy('正在加载语言插件…');
send('ready');
