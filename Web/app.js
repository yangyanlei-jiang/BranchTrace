'use strict';
const send = (action, data={}) => window.webkit?.messageHandlers?.branchtrace?.postMessage({action, ...data});
const S = {
  recent: [], plugins: [], data: null, graph: null, index: new Map(), files: new Map(),
  changed: [], out: new Map(), incoming: new Map(), entries: [], mode:'files',
  fileType:'', fileScope:'', fileBySize:false, codeFull:false,
  closedFolders:new Set(), filteredClosedFolders:new Set(), folderFilter:'',
  active: null, selected: null, tab:'diff', wrap: true, demo: false, busy: false
};
function welcome() {
  closeFileMenu();
  DeskGit.home();
  CodexAI.leave();
  $('#desk').hidden = true;
  $('#home').hidden = false;
  $('#home').innerHTML = `
    <header><div class="brand">BranchTrace</div><span class="spacer"></span>
      ${languageButton()}${Settings.button()}<button data-act="help" class="quiet">${icon('help')}${tr('使用说明')}</button></header>
    <div class="welcome">
      <section class="intro">
        <div class="eyebrow">${icon('branch',18)} ${tr('GIT 分支分析')}</div>
        <h1>${tr('从接口出发，<br>看清每一步改动。')}</h1>
        <p>${tr('关联本地仓库，将当前分支的代码改动串成调用链。<br>点击任意节点，查看对应的源码和差异。')}</p>
        <div class="actions"><button class="primary" data-act="choose">${icon('folder',18)}${tr('关联 Git 仓库')} <kbd>${shortcut('⌘O')}</kbd></button>
          <button data-act="example">${tr('体验示例')} ${icon('right')}</button></div>
        <div class="drop-hint">${tr('拖入项目文件夹或任意项目文件，自动关联 Git 仓库。')}</div><div id="recent"></div>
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
    <footer><span>${icon('lock',14)}${tr('本地只读分析')}</span><span class="spacer"></span><button data-act="plugins">${icon('plug',14)}${tr('语言插件')}</button><button data-act="updates">${tr('检查更新')} ${S.version ? '· v'+h(S.version) : ''}</button></footer>`;
  recentList();
}
function recentList() {
  $('#recent').innerHTML = S.recent.length ? `<div class="recent-head">${tr('最近打开')} <button data-act="clear">${tr('清空记录')}</button></div>${S.recent.map((p,i) => `<button class="recent-row" title="${h(p)}" data-act="recent" data-index="${i}">${icon('folder')}<strong class="clip">${h(leaf(p))}</strong><span class="clip">${h(dir(p))}</span>${icon('next',14)}</button>`).join('')}` : `<div class="compat">${icon('plug',15)} <span>${S.plugins.map(p=>h(p.name)).join(' · ')}</span></div>`;
}
function busy(message='') {
  if (message) { closeProjects(); closeFileMenu(); closeCodeMenu(); }
  S.busy = !!message;
  send('busy',{value:S.busy});
  $('#busy').hidden = !message;
  $('#progress').textContent = message;
}
function failure(message) {
  if ($('#desk').hidden && $('#home').hidden) welcome();
  busy();
  dialog(tr('暂时无法完成分析'), `<p>${h(diagnostic(message))}</p><div class="actions"><button class="primary" data-act="choose">${tr('重新选择仓库')}</button><button data-act="close">${tr('关闭')}</button></div>`);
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
      if (!$('#home').hidden) recentList();
      send('extensions',{names:data.extensions});
      if (!analyzing) {
        // Let the host open its pending project without flashing the start page.
        if ($('#desk').hidden && $('#home').hidden) send('busy',{value:false});
        else busy();
      }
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
    } else failure(tr('语言插件未能初始化。') + e.message);
  };
}
function fileFallback(input, reason) {
  const nodes = input.data.files.filter(f=>f.changed).map(f=>({
    id:f.path, path:f.path, kind:'file', name:leaf(f.path), line:1, changed:true,
    additions:f.additions, deletions:f.deletions, hunks:[]
  }));
  display(input, {nodes, entries:nodes.map(n=>n.id), edges:[], warnings:[tr('已退回文件视图。') + reason]});
  S.mode = 'files';
  sidebar();
}
function analyze(data, demo=false, exampleNode) {
  busy(tr('正在追溯调用链…'));
  analyzing = {data,demo,exampleNode};
  worker.postMessage(data);
  timer = setTimeout(()=>{
    worker.terminate();
    const input = analyzing;
    analyzing = null;
    fileFallback(input, tr('分析超过 25 秒。'));
    startEngine(engine);
  },25000);
}

function display({data,demo,exampleNode},graph) {
  if (S.codeFull && (data.focusPath || S.data?.root!==data.root)) setCodeFull(false);
  if (S.full && data.focusPath) setFull(false);
  const preserve = !$('#desk').hidden && S.demo===demo && S.data?.root === data.root && S.data?.source===data.source;
  const prior = preserve && S.index.get(S.selected);
  const sameRepo=preserve && S.data.branch===data.branch;
  if (!sameRepo || data.focusPath || S.data.base!==data.base || S.data.includeWorking!==data.includeWorking)
    S.fileType=S.fileScope='';
  S.demo = demo;
  S.data = data;
  S.graph = graph;
  S.index = new Map(graph.nodes.map(n=>[n.id,n]));
  S.files = new Map(data.files.map(f=>[f.path,f]));
  S.changed = data.files.filter(f=>f.changed);
  restoreWatches(sameRepo);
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
  S.entries.sort((a,b)=>{
    if (!a.impact || !b.impact) return weight(a)-weight(b);
    const x=a.impact, y=b.impact;
    return (y.additions+y.deletions)-(x.additions+x.deletions) || y.methods-x.methods || y.changes-x.changes;
  });
  S.warnings = [...new Set([...data.warnings,...graph.warnings])];
  S.noticeCount=S.warnings.length+(data.skipped||[]).length;
  if (!preserve || data.focusPath) {
    S.active=null;
    S.mode='files';
    $('#search').value='';
    S.closedFolders.clear();
    S.filteredClosedFolders.clear();
  }
  $('#home').hidden=true;
  $('#desk').hidden=false;
  busy();
  toolbar();
  const selection = exampleNode
    ? graph.nodes.find(n=>exampleNode==='route' ? n.route==='POST /api/orders' : n.name===exampleNode)
    : prior && graph.nodes.find(n=>n.path===prior.path && n.name===prior.name);
  if (data.focusPath) {
    if (S.files.get(data.focusPath)?.changed) {
      chooseFile(data.focusPath);
      $('#items .current')?.scrollIntoView({block:'nearest'});
      return;
    }
    toast(tr('当前文件没有改动，已打开所在仓库。'));
  } else if (preserve && S.scope && S.files.get(S.scope.path)?.changed) {
    const prev = S.scope;
    chooseFile(prev.path,selection?.id===prev.method ? prev.method : '',S.active);
    return;
  }
  const first = selection ? findEntry(selection.id) : S.entries[0];
  chooseEntry(first?.id, selection?.id);
}
function toolbar() {
  const d = S.data;
  const source = d.source ?? d.branch;
  const canWork = d.canIncludeWorking !== false;
  const workingHint = canWork ? tr('包括暂存、未暂存及未跟踪文件的最终内容')
    : tr('仅当左侧为当前分支或 HEAD 时可包含工作区') + ' · ' + d.branch;
  const sum = S.changed.reduce((a,f)=>({additions:a.additions+f.additions,deletions:a.deletions+f.deletions}), {additions:0,deletions:0});
  $('#toolbar').innerHTML = `
    <button class="brand" data-act="home" title="${tr('起始页 ⌘0')}">BranchTrace</button>
    <i class="rule"></i>
    <div class="project-switch">
      <button class="repo" data-act="projects" aria-haspopup="menu" aria-expanded="false" aria-controls="projects"
        aria-label="${tr('切换项目')} · ${h(d.name)}" title="${tr('切换项目')} · ${h(S.demo?tr('示例仓库'):d.root)}">
        ${icon('folder',17)}<strong class="clip">${h(d.name)}</strong>${S.demo?`<em>${tr('示例')}</em>`:''}${icon('down',14)}
      </button>
      <div id="projects" role="menu" aria-label="${tr('切换项目')}" hidden></div>
    </div>
    <div class="compare">
      <button class="branch" title="${tr('分析分支')} · ${h(source)}" data-act="compareSource" ${S.demo?'disabled':''}>
        ${icon('branch',15)}<b class="clip">${h(source)}</b>${S.demo?'':icon('down',13)}
      </button>
      ${S.demo?icon('right',15):`<button class="swap" data-act="swap" title="${tr('交换左右分支')}" aria-label="${tr('交换左右分支')}" ${source===d.base?'disabled':''}>${icon('swap',16)}</button>`}
      <button title="${tr('比较基准')} ${h(d.base)}" data-act="base" ${S.demo?'disabled':''}><span class="clip">${h(d.base)}</span>${S.demo?'':icon('down',13)}</button>
    </div>
    <span class="spacer"></span>
    ${S.demo ? `<button data-act="choose" class="primary">${icon('folder')}${tr('关联 Git 仓库')}</button>` :
    `<label class="working${canWork?'':' unavailable'}" title="${h(workingHint)}"><input type="checkbox" id="working" ${d.includeWorking?'checked':''} ${canWork?'':'disabled'}>${tr('包含工作区')}</label>
    ${actionButton('refresh','refresh',tr('刷新分析 ⌘R'))}${actionButton('choose','folder',tr('打开其他仓库 ⌘O'))}`}
    ${languageButton()}${Settings.button()}${actionButton('help','help',tr('使用说明'))}
  `;
  $('#plugins').innerHTML = `${icon('plug')}${tr('语言插件')} <span class="spacer"></span>${S.plugins.length} ${tr('个已加载')} ${icon('next',14)}`;
  $('#status').innerHTML = `<span class="ok">${icon('check',14)}${S.demo?tr('示例仓库'):tr('本地分析完成')}</span>
    <span>${amount(S.changed.length,"file","个文件")} ${stats(sum)}</span> <span>${amount(S.entries.filter(n=>n.route).length,"endpoint","个接口")}</span>
    ${S.noticeCount ? `<button class="warning" data-act="warnings">${icon('warn',14)}${amount(S.noticeCount,"note","条提示")}</button>` : ''}
    <span class="spacer"></span><span title="${tr('共同祖先 → 左侧提交')} · ${h(source)}" class="hash">${h(d.mergeBase || tr('空目录'))} → ${h(d.head || tr('未提交'))}</span><span>${icon('lock',12)}${tr('本地只读')}</span>`;
  DeskGit.mount();
  CodexAI.visit();
}
function closeProjects(restoreFocus=false) {
  const menu = $('#projects');
  if (!menu || menu.hidden) return;
  menu.hidden = true;
  const trigger = $('.repo');
  trigger.setAttribute('aria-expanded','false');
  if (restoreFocus) trigger.focus();
}
function openProjects(last=false) {
  const menu = $('#projects');
  if (!menu || S.busy || S.full || $('#desk').hidden) return;
  const row = (name, path, index) => {
    const current = index === undefined;
    return `<button role="menuitem" tabindex="-1" title="${h(path)}"
      ${current ? 'disabled aria-current="true"' : `data-act="recent" data-index="${index}"`}>
      ${icon('folder',16)}<span class="project-name"><strong class="clip">${h(name)}</strong>
      <small class="clip"><bdi dir="ltr">${h(path)}</bdi></small></span>${current ? icon('check',16) : ''}
    </button>`;
  };
  // The native host addresses recent repositories by their original index.
  // Compare full Git roots so equally named projects stay distinguishable.
  const seen = new Set(S.demo ? [] : [S.data.root]);
  const rows = [row(S.data.name, S.demo ? tr('示例仓库') : S.data.root)];
  S.recent.forEach((path, index) => {
    if (seen.has(path)) return;
    seen.add(path);
    rows.push(row(leaf(path), path, index));
  });
  menu.innerHTML = rows.join('') + `<div role="separator"></div>
    <button role="menuitem" tabindex="-1" data-act="choose">${icon('plus',16)}${tr('新增项目')}<span class="spacer"></span><kbd>${shortcut('⌘O')}</kbd></button>`;
  $('.repo').setAttribute('aria-expanded','true');
  menu.hidden = false;
  const items = menu.querySelectorAll('button:not(:disabled)');
  items[last ? items.length - 1 : 0].focus();
}
document.addEventListener('pointerdown',e=>{
  if (!e.target.closest('.project-switch')) closeProjects();
},true);
window.addEventListener('blur',()=>closeProjects());
document.addEventListener('keydown',e=>{
  const menu = $('#projects');
  if (!menu || S.busy) return;
  if (menu.hidden) {
    if (e.target !== $('.repo') || !['ArrowDown','ArrowUp'].includes(e.key)) return;
    e.preventDefault();
    hideInspector();
    openProjects(e.key==='ArrowUp');
    return;
  }
  if (e.key==='Tab') return closeProjects(true);
  if (!['Escape','ArrowUp','ArrowDown','Home','End'].includes(e.key)) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  if (e.key==='Escape') return closeProjects(true);
  const items = [...menu.querySelectorAll('button:not(:disabled)')];
  const index = items.indexOf(document.activeElement);
  const step = e.key==='ArrowUp' ? -1 : 1;
  items[e.key==='Home' ? 0 : e.key==='End' ? items.length-1 : (index+step+items.length)%items.length].focus();
},true);
function refresh({source=S.data?.source,base=S.data?.base,working=S.data?.workingPreference ?? S.data?.includeWorking}={}) {
  if (S.demo || !S.data || $('#desk').hidden || S.busy) return;
  send('refresh',{source,base,working});
}
function chooseRef(side) {
  dialog(tr(side==='source'?'选择分析分支':'选择比较基准'),`<p>${tr('显示左侧分支从共同祖先以来的改动。选择或交换分支不会改变工作区。')}</p>
    <input id="refFilter" type="search" placeholder="${tr('搜索本地或远程分支')}" autocomplete="off" spellcheck="false">
    <div id="refs"></div>`);
  function filter() {
    const q=$('#refFilter').value.toLowerCase();
    $('#refs').innerHTML = S.data.refs.map((ref,i)=>({ref,i})).filter(({ref})=>ref.toLowerCase().includes(q)).slice(0,300).map(({ref,i})=>
      `<button class="row" data-act="ref" data-side="${side}" data-index="${i}" title="${h(ref)}">${icon('branch',15)}<span class="clip">${h(ref)}</span>
      <small>${ref==='HEAD'?tr('当前提交'):ref==='HEAD~1'?tr('上一次提交'):ref===S.data.branch?tr('当前分支'):''}</small>
      <span class="spacer"></span>${ref===S.data[side]?icon('check'):''}</button>`).join('') || `<p>${tr('没有匹配的分支')}</p>`;
  }
  $('#refFilter').oninput = filter;
  $('#refFilter').focus();
  filter();
}
function sidebar() {
  closeFileMenu();
  const byEntry=!S.codeFull && S.mode==='entries';
  $('#modes').innerHTML = S.codeFull
    ? `${icon('folder',15)}<strong>${tr('变更文件')}</strong><em>${S.changed.length}</em><span class="spacer"></span>${actionButton('codeFiles','close',lang('Hide changed files','隐藏变更文件'))}`
    : `<button data-act="files" class="${!byEntry?'on':''}" aria-pressed="${!byEntry}">${tr('文件')} <em>${S.changed.length}</em></button>
    <button data-act="entries" class="${byEntry?'on':''}" aria-pressed="${byEntry}">${tr('入口')} <em>${S.entries.length}</em></button>`;
  $('#fileFilter').hidden=$('#fileTools').hidden=byEntry;
  $('#search').placeholder=tr(byEntry?'搜索接口、函数、文件':'搜索文件或路径');
  $('#search').setAttribute('aria-label',$('#search').placeholder);
  const q = $('#search').value.trim().toLowerCase();
  if (!byEntry) return fileList(q);
  const matches = (n) => [n.path,n.name,n.route,n.owner].some(x=>x?.toLowerCase().includes(q));
  const group = (title,html) => html ? `<h4>${title}</h4>${html}` : '';
  const nodeRow = (n,act) => {
    const impact=act==='entry' && n.impact;
    const top=impact && n===S.entries[0];
    const description=impact ? ' · '+amount(impact.additions+impact.deletions,'changed line','行改动')+
      ' · '+amount(impact.methods,'changed method','个改动方法') : '';
    const location=n.kind==='file'?dir(n.path)||tr('仓库根目录'):leaf(n.path)+' : '+n.line;
    return `<button class="item ${(act==='entry'?S.active:S.selected)===n.id?'current':''}" data-act="${act}" data-id="${h(n.id)}" title="${h(nodeTitle(n)+' · '+n.path+description)}">
      <strong>${n.route?routeLabel(n):icon(glyph(n),15)+`<span class="clip">${h(nodeTitle(n))}</span>`}
        ${top?`<span class="crown" role="img" aria-label="${tr('改动最多的接口')}" title="${tr('改动最多的接口')}">${icon('crown',16)}</span>`:''}</strong>
      <small class="item-meta"><span class="clip">${h(location)}</span>${impact?stats(impact):''}</small></button>`;
  };
  const filtered = S.entries.filter(matches);
  const entries = filtered.slice(0,1000);
  const result = [
    group(tr('接口入口'),entries.filter(n=>n.route).map(n=>nodeRow(n,'entry')).join('')),
    group(tr('函数与模块'),entries.filter(n=>!n.route && S.out.has(n.id)).map(n=>nodeRow(n,'entry')).join('')),
    group(tr('独立改动'),entries.filter(n=>!n.route && !S.out.has(n.id)).map(n=>nodeRow(n,'entry')).join('')),
    q ? group(tr('链路节点'),S.graph.nodes.filter(n=>matches(n)&&!S.entryIDs.has(n.id)).slice(0,300).map(n=>nodeRow(n,'node')).join('')) : ''
  ].join('');
  const cut = filtered.length > entries.length ? `<div class="notice">${tr('显示前 1,000 个入口，请搜索以缩小范围。')}</div>` : '';
  $('#items').innerHTML = (result + cut) || `<div class="nothing">${q?tr('没有匹配结果'):tr('暂无改动')}</div>`;
}

function guide() {
  const sections = language==='en' ? [
    ['1  Open a trusted repository','Drop a folder or file into the window or press ⌘O. BranchTrace locates the Git root automatically. Click the project name in the toolbar to switch or add projects. Clear recent paths on the home screen.'],
    ['2  Compare branches','Choose either branch or use ⇄ to swap them. The graph shows changes on the left since the common ancestor with the right. Working tree is available only for the checked-out branch or HEAD on the left. Press ⌘R to refresh.'],
    ['3  Follow a call','Select a route, or choose a file and use the two menus above its graph to explore callers and methods. Click a node to see its diff and source. Use ⌘F to search. Drag to pan and pinch to zoom. Press Esc to exit the full-screen graph.'],
    ['Reading the graph','Green marks changed nodes. Dashed amber lines indicate possible runtime dispatch. Dotted links show imports. Static analysis may miss dynamic calls or resolve similar names incorrectly. All changes remain available under Files.']
  ] : [
    ['1　关联可信的本地仓库','将项目文件或文件夹拖入窗口，或按 ⌘O 选择。应用会自动定位 Git 根目录。点击顶部项目名称即可切换或新增项目。可在起始页清空最近打开的记录。'],
    ['2　选择比较分支','点击左右分支名分别选择，点 ⇄ 互换。链路图展示左侧分支从共同祖先以来的改动。左侧为当前检出的分支或 HEAD 时，可以勾选「包含工作区」。按 ⌘R 刷新。'],
    ['3　沿调用链查看差异','从入口进入，或选择文件，通过图上方的两个菜单切换入口与方法。点击节点查看对应的差异与源码。按 ⌘F 搜索，拖动空白处平移，双指捏合缩放，按 Esc 退出画布全屏。'],
    ['如何读图','绿色表示有改动，橙色虚线表示可能的运行时版本分派，点线表示文件引用。动态调用、依赖注入和同名方法可能导致遗漏或误判。文件列表保留所有变更。']
  ];
  dialog(tr('使用 BranchTrace'),sections.map(([title,text])=>`<h3>${title}</h3><p>${shortcut(text)}</p>`).join('') + `<button class="primary" data-act="updates">${tr('检查更新')} · v${h(S.version)}</button>`);
}
function pluginList() {
  dialog(tr('语言插件'),`<p>${tr('仅加载随应用分发的插件。未匹配插件的改动仍可查看文件差异。')}</p>
    ${S.plugins.map(p=>`<div class="plugin"><b>${h(p.name)}</b><code>${h(p.extensions.map(e=>'.'+e).join('  '))}</code><span class="spacer"></span>${icon('check')}</div>`).join('')}
    <p>${tr('开发者可在源码的 Web/plugins 目录注册新语言，重新构建后生效。详见 PLUGINS.md。')}</p>`);
}
function action(act,el) {
  if ($('#updater').open) return;
  if (act==='updates') return Updater.open();
  if (S.busy) return;
  if (act!=='projects') closeProjects(act==='choose' || act==='recent');
  if (act==='settings' && $('#modal').open) return;
  if ($('#modal').open) $('#modal').close();
  if (['method','methods','dismiss','track'].includes(act)) return inspectAction(act,el);
  hideInspector();
  const id=el?.dataset.id, i=Number(el?.dataset.index);
  switch(act) {
    case 'settings': Settings.open(); break;
    case 'language': language=language==='en'?'zh':'en'; send('language',{value:language}); localize(); break;
    case 'home': setCodeFull(false); setFull(false); welcome(); break;
    case 'projects': $('#projects').hidden ? openProjects() : closeProjects(true); break;
    case 'choose': send('choose'); break;
    case 'editorSettings': send('editorSettings'); break;
    case 'recent': send('recent',{index:i}); break;
    case 'clear': send('clear'); break;
    case 'example': analyze(exampleSnapshot(),true); break;
    case 'refresh': refresh(); break;
    case 'help': guide(); break;
    case 'plugins': pluginList(); break;
    case 'compareSource': if(!S.demo) chooseRef('source'); break;
    case 'base': if(!S.demo) chooseRef('base'); break;
    case 'swap':
      if (!S.demo && S.data.source!==S.data.base) refresh({source:S.data.base,base:S.data.source});
      break;
    case 'ref': refresh({[el.dataset.side]:S.data.refs[i]}); break;
    case 'warnings': analysisNotes(); break;
    case 'search': if(!$('#desk').hidden){ if(S.codeFull) setCodeFiles(true); $('#search').focus(); $('#search').select(); } break;
    case 'entries': case 'files': S.mode=act; sidebar(); $('#items .current')?.scrollIntoView({block:'nearest'}); break;
    case 'folder': toggleFileFolder(el); break;
    case 'fileFilter': fileFilterDialog(); break;
    case 'fileType': case 'fileScope': case 'fileClear': case 'fileSort': updateFileList(act,id); break;
    case 'swapPanes': DeskGit.swapPanes(); break;
    case 'links': toggleLinks(); break;
    case 'codeFull': setCodeFull(!S.codeFull); break;
    case 'codeFiles': setCodeFiles($('#desk').classList.contains('code-files-hidden')); break;
    case 'codePlus': zoomCode(codeZoom+10); break;
    case 'codeMinus': zoomCode(codeZoom-10); break;
    case 'codeReset': zoomCode(100); break;
    case 'full': if (S.codeFull) setCodeFull(false); else setFull(!S.full); break;
    case 'drawer': toggleDrawer(); break;
    case 'entry':
      if (S.index.get(id)?.kind==='file' && !S.out.has(id)) chooseFile(S.index.get(id).path);
      else chooseEntry(id); break;
    case 'node':
      goNode(id);
      if(S.full) toggleDrawer(true);
      if (el?.classList.contains('node')) inspectNode();
      break;
    case 'file': {
      chooseFile(S.changed[i].path);
      if (S.codeFull && innerWidth<=680) setCodeFiles(false);
      break;
    }
    case 'unwatch': case 'watch': case 'watches': case 'step': watchAction(act,i); break;
    case 'callers': showCallers(); break;
    case 'caller': jumpLine(id,Number(el.dataset.line)); break;
    case 'plus': zoom(1.15); break;
    case 'minus': zoom(1/1.15); break;
    case 'fit': fitGraph(); break;
    case 'reset': zoom(1/camera.k); break;
    case 'wrap': Settings.toggleWrap(); break;
    case 'fileTab': case 'diff': case 'source': S.tab=act==='fileTab'?'file':act;detail();break;
    case 'prev': detail(page-500);break;
    case 'more': detail(page+500);break;
    case 'reveal': send('reveal',{path:S.index.get(S.selected).path});break;
    case 'copyFilePath': {
      const path=S.data.root.replace(/\/$/,'')+'/'+S.changed[i].path;
      send('copy',{value:platform==='windows'?path.replaceAll('/','\\'):path});
      break;
    }
    case 'copy': {
      const n=S.index.get(S.selected);
      send('copy',{value:n.path+(S.tab==='file'?'':':'+n.line)});
      break;
    }
  }
}
document.addEventListener('click', e=>{
  const example=e.target.closest('[data-example]');
  if (example && !S.busy) return analyze(exampleSnapshot(),true,example.dataset.example);
  const el=e.target.closest('button[data-act],#scene .node[data-act]');
  if(el) action(el.dataset.act,el);
  else if(e.target===$('#modal')) {
    const r=e.target.getBoundingClientRect();
    if (e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom) e.target.close();
  }
});
document.addEventListener('change',e=>{
  if (e.target.id==='fileEntry') chooseFile(S.scope.path,S.scope.method,e.target.value);
  if (e.target.id==='fileMethod') chooseFile(S.scope.path,e.target.value,S.active);
  if (e.target.id==='working') {
    refresh({working:e.target.checked});
    e.target.checked=S.data.includeWorking;
  }
});
$('#magnifier').innerHTML=icon('search',15);
$('#fileFilter').innerHTML=icon('filter');
$('#search').oninput=sidebar;
let transfer;
window.hostEvent=(event,payload)=>{
  switch(event) {
    case 'copyCodeResult': toast(payload?lang('Copied','复制成功'):tr('复制失败，请重试'));break;
    case 'copyResult': toast(tr(payload?'路径复制成功':'复制失败，请重试'));break;
    case 'codex': CodexAI.receive(payload); break;
    case 'workbench': DeskGit.receive(payload);break;
    case 'update': Updater.receive(payload);break;
    case 'init':
      language=payload.language==='zh'?'zh':'en';
      platform=payload.platform==='windows'?'windows':'macos';
      S.version=payload.version;
      S.recent=payload.recent;
      Settings.load(payload.preferences);
      CodexAI.init();
      localize(payload.opening);
      startEngine(payload.engine);
      if (payload.preferences?.updates!=='off') Updater.check();
      break;
    case 'recent': closeProjects(); S.recent=payload; if (!$('#home').hidden) recentList(); break;
    case 'loading': hideInspector(); transfer=null; $('#modal').close(); busy(tr('正在读取 Git 差异…'));break;
    case 'snapshotStart': transfer=payload; transfer.files=[]; break;
    case 'snapshotChunk': transfer.files.push(...payload); break;
    case 'snapshotEnd': { const batch=transfer; transfer=null; analyze(batch); break; }
    case 'snapshot': analyze(payload);break;
    case 'fullscreenExit': setCodeFull(false,false); setFull(false,false); break;
    case 'error': transfer=null; failure(payload); break;
    default: action(event);
  }
};
localize(true);
busy(tr('正在加载语言插件…'));
send('ready');

function localize(opening=false) {
  document.documentElement.lang = language==='zh'?'zh-CN':'en';
  $('.search kbd').textContent=shortcut('⌘F');
  $('#fileFilter').title=tr('筛选文件');
  $('#fileFilter').setAttribute('aria-label',tr('筛选文件'));
  $('#split').title=tr('拖动调整宽度');
  zoomControls();
  if ($('#desk').hidden) { if (!opening) welcome(); return; }
  const offset=$('.codearea')?.scrollTop || 0;
  toolbar();
  sidebar();
  graphChrome();
  markGraph();
  scene.querySelectorAll('.node').forEach(card=>{
    const n=S.index.get(card.dataset.id);
    if (n) card.querySelector('.node-sub').textContent=graphSubtitle(n);
  });
  scene.querySelectorAll('.edge-name').forEach(label=>{
    label.textContent=edgeDescription(label.classList.contains('constant')?'constant':label.classList.contains('dispatch')?'dispatch':'pipeline');
  });
  fitGraphLabels('.node-sub');
  detail(page);
  if ($('.codearea')) $('.codearea').scrollTop=offset;
}
function analysisNotes() {
  const reasons = {
    size:lang('Over the 4 MiB file limit','超过单文件 4 MiB 上限'),
    link:lang('Symbolic link','符号链接'),
    io:lang('File unavailable','文件不可读'),
    encoding:lang('Binary or non-UTF-8','二进制或非 UTF-8 文本'),
    patch:lang('Patch limit','补丁超限')
  };
  const skipped=S.data.skipped||[];
  const list=changed=>{
    const lines=skipped.filter(f=>f.changed===changed);
    if (!lines.length) return '';
    const title=changed?tr('变更文件'):lang('Unchanged context files','未改动的上下文文件');
    return `<h3>${title} (${lines.length})</h3>`+lines.map(f=>`<p class="file-note"><code>${h(f.path)}</code>
      <br>${h(reasons[f.reason]||f.reason)} ${f.bytes!=null?' · '+Math.ceil(f.bytes/1024)+' KiB':''}</p>`).join('');
  };
  dialog(tr('分析提示'),S.warnings.map(w=>`<p>${h(diagnostic(w))}</p>`).join('')+list(true)+list(false));
}
