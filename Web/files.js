'use strict';
// The change vs. the comparison base and the locations of edits are independent.
const fileTypes = {U:'合并冲突','?':'未跟踪',A:'新增',M:'已修改',D:'已删除',R:'已重命名',C:'已复制',T:'类型变更'};
const fileLocations = {
  committed:['commit','已提交'], staged:['layers','已暂存'], working:['edit','工作区'], conflict:['warn','待解决']
};
// A conflicted deletion keeps its underlying D for code navigation.
const cardStatus = f => f.scopes?.includes('conflict') ? 'U' : f.status;
function fileScopes(f) {
  if (cardStatus(f)==='U') return ['conflict'];
  if (f.status==='?') return ['working'];
  return f.scopes || [];
}
function fileCard(f, index, selected) {
  const status=cardStatus(f);
  const scopes=fileScopes(f);
  const path=f.oldPath ? f.oldPath+' → '+f.path : f.path;
  const title=[path,tr(fileTypes[status]||status),...scopes.map(k=>tr(fileLocations[k][1]))].join(' · ');
  const old=f.oldPath && (leaf(f.oldPath)===leaf(f.path) ? f.oldPath : leaf(f.oldPath));
  const caption=old || tr(fileTypes[status]||status);
  const labels=scopes.map(k=>{
    const [glyph,label]=fileLocations[k];
    return `<span class="place" data-location="${k}" title="${tr(label)}">${icon(glyph,13)}<span>${tr(label)}</span></span>`;
  }).join('');
  const counts=status==='U' || !(f.additions||f.deletions) ? '<span class="stats">—</span>' : stats(f,true);
  return `<div class="file-entry"><button class="item file-card ${selected?'current':''}" data-act="file" data-index="${index}" data-status="${h(status)}"
      title="${h(title)}" aria-label="${h(title)}" aria-pressed="${selected}">
    <strong><em class="status">${h(status)}</em><span class="clip">${h(leaf(f.path))}</span>${counts}</strong>
    <small class="item-meta">${old?icon('origin',13):''}<span class="clip">${h(caption)}</span>
      <span class="places">${labels}</span></small></button>
    ${!S.demo?`<button class="file-more" data-index="${index}" aria-haspopup="menu" aria-expanded="false" title="${lang('File actions','文件操作')}" aria-label="${lang('File actions','文件操作')} · ${h(f.path)}">•••</button>`:''}</div>`;
}
function closedFileFolders() {
  return S.folderFilter ? S.filteredClosedFolders : S.closedFolders;
}
function toggleFileFolder(button) {
  const path=button.dataset.path, closed=closedFileFolders();
  const collapse=button.getAttribute('aria-expanded')==='true';
  if (collapse) closed.add(path);
  else closed.delete(path);
  button.setAttribute('aria-expanded',String(!collapse));
  button.nextElementSibling.hidden=collapse;
}
function fileTree(rows,selected) {
  const folder=()=>({folders:new Map(),files:[],count:0});
  const root=folder(), closed=closedFileFolders();
  // Insert sorted rows in order so a folder with a conflict stays near the top.
  for (const row of rows) {
    let parent=root;
    for (const name of row.f.path.split('/').slice(0,-1)) {
      if (!parent.folders.has(name)) parent.folders.set(name,folder());
      parent=parent.folders.get(name);
      parent.count++;
    }
    parent.files.push(row);
  }
  function render(parent,prefix,depth) {
    let html='';
    for (const [name,child] of parent.folders) {
      const path=prefix+name, open=!closed.has(path);
      const label=h(path+' · '+amount(child.count,'file','个文件'));
      html+=`<button class="file-folder" data-act="folder" data-path="${h(path)}"
        aria-expanded="${open}" title="${label}" aria-label="${label}">
        ${icon('next',13)}${icon('folder',15)}<span class="clip">${h(name)}</span><em>${child.count}</em>
      </button><div class="folder-contents" style="--indent:${Math.min(depth+1,4)*9}px" ${open?'':'hidden'}>
        ${render(child,path+'/',depth+1)}
      </div>`;
    }
    return html+parent.files.map(({f,i})=>fileCard(f,i,selected===f.path)).join('');
  }
  return render(root,'',0);
}
function fileList(q) {
  const {fileType:type,fileScope:scope,fileBySize:bySize}=S;
  // Reveal search hits without losing the user's unfiltered folder layout.
  const filterKey=q||type||scope ? JSON.stringify([q,type,scope]) : '';
  if (S.folderFilter!==filterKey) {
    S.filteredClosedFolders.clear();
    S.folderFilter=filterKey;
  }
  const order=Object.keys(fileTypes);
  const selected=(!S.codeFull && S.scope?.path) || S.index.get(S.selected)?.path;
  // Keep the original snapshot indices used by chooseFile after filtering and sorting.
  const rows=S.changed.map((f,i)=>({f,i,status:cardStatus(f)})).filter(({f,status})=>
    (!type||status===type) && (!scope||fileScopes(f).includes(scope)) &&
    (!q||f.path.toLowerCase().includes(q)||f.oldPath?.toLowerCase().includes(q)));
  rows.sort((a,b)=>
    Number(b.status==='U')-Number(a.status==='U') ||
    (bySize ? (b.f.additions+b.f.deletions)-(a.f.additions+a.f.deletions) : order.indexOf(a.status)-order.indexOf(b.status)));
  const filter=[type && tr(fileTypes[type]),scope && tr(fileLocations[scope][1])].filter(Boolean).join(' · ');
  $('#fileFilter').classList.toggle('active',!!filter);
  const label=filter || tr('全部文件');
  const summary=`<span class="clip">${label}</span><span>· ${rows.length}</span>`;
  $('#fileTools').innerHTML=`${filter?`<button data-act="fileClear" title="${tr('清除筛选')} · ${label}">${summary}${icon('close',13)}</button>`:summary}
    <button data-act="fileSort" title="${tr(bySize?'按状态':'按改动量')}">${tr(bySize?'按改动量':'按状态')}${icon('sort',13)}</button>`;
  $('#items').innerHTML=fileTree(rows,selected) ||
    `<div class="nothing">${tr(q||filter?'没有匹配结果':'暂无改动')}</div>`;
}
function fileFilterDialog() {
  const types=Object.entries(fileTypes).map(([key,label])=>
    `<button data-act="fileType" data-id="${key}" data-status="${key}" aria-pressed="${S.fileType===key}">
      <em class="status">${key}</em>${tr(label)}<span class="spacer"></span>${S.changed.filter(f=>cardStatus(f)===key).length}</button>`);
  const locations=Object.entries(fileLocations).filter(([key])=>key!=='conflict').map(([key,[glyph,label]])=>
    `<button data-act="fileScope" data-id="${key}" aria-pressed="${S.fileScope===key}">${icon(glyph)}${tr(label)}</button>`);
  dialog(tr('筛选文件'),`<h3>${tr('变更类型')}</h3><div class="file-filters">${types.join('')}</div>
    <h3>${tr('改动位置')}</h3><div class="file-filters locations">${locations.join('')}</div>
    <div class="actions"><button data-act="fileClear">${tr('清除筛选')}</button></div>`);
}
function updateFileList(act,id) {
  if (act==='fileSort') S.fileBySize=!S.fileBySize;
  else if (act==='fileClear') S.fileType=S.fileScope='';
  else S[act]=S[act]===id?'':id;
  fileList($('#search').value.trim().toLowerCase());
  $('#items').scrollTop=0;
  if (act==='fileSort') $('[data-act="fileSort"]').focus();
  else $('#fileFilter').focus();
}

let fileTrigger;
function closeFileMenu(focus=false) {
  if (!fileTrigger) return;
  $('#fileMenu')?.remove();
  fileTrigger.setAttribute('aria-expanded','false');
  if (focus) fileTrigger.focus();
  fileTrigger=null;
}
function openFileMenu(trigger) {
  const again=trigger===fileTrigger;
  closeFileMenu();
  if (again || S.busy) return;
  const index=Number(trigger.dataset.index), f=S.changed[index], scopes=fileScopes(f);
  const working=scopes.includes('working'), staged=scopes.includes('staged');
  const untracked=f.status==='?', deleted=f.status==='D';
  const menu=document.createElement('div');
  menu.id='fileMenu';
  menu.setAttribute('role','menu');
  menu.setAttribute('aria-label',f.path);
  const entry=(action,label,available)=>`<button role="menuitem" data-git="single:${index}:${action}" ${available?'':'disabled'}>${label}</button>`;
  const editable=S.data.includeWorking && S.data.canIncludeWorking && (working||staged);
  const gitActions=editable ? entry('stage',lang('Stage file','暂存文件'),working)+
    (staged?entry('unstage',lang('Unstage file','取消暂存文件'),true):'')+
    entry(deleted?'restore':'discard',deleted?lang('Restore file','恢复文件'):lang('Discard changes','丢弃文件改动'),working&&!untracked&&['M','D','A','R'].includes(f.status))+
    entry('remove',lang('Stop tracking','移除文件'),working&&!staged&&f.status==='M')+
    entry('ignore',lang('Ignore locally','忽略文件'),untracked&&!staged)+
    '<hr>' : '';
  menu.innerHTML=gitActions+
    `<button role="menuitem" data-act="copyFilePath" data-index="${index}">${tr('复制文件路径')}</button>`+
    entry('reveal',tr('在访达中显示'),!deleted);
  document.body.append(menu);
  const rect=trigger.getBoundingClientRect();
  menu.style.left=Math.max(6,Math.min(innerWidth-menu.offsetWidth-6,rect.right-menu.offsetWidth))+'px';
  menu.style.top=(rect.bottom+menu.offsetHeight+6>innerHeight?rect.top-menu.offsetHeight-4:rect.bottom+4)+'px';
  fileTrigger=trigger;
  trigger.setAttribute('aria-expanded','true');
  menu.querySelector('button:enabled')?.focus({preventScroll:true});
}
document.addEventListener('click',e=>{
  const trigger=e.target.closest('.file-more');
  if (trigger) openFileMenu(trigger);
  else closeFileMenu();
});
document.addEventListener('contextmenu',e=>{
  const trigger=e.target.closest('.file-entry')?.querySelector('.file-more');
  if (trigger) { e.preventDefault();openFileMenu(trigger); }
});
document.addEventListener('keydown',e=>{
  if (!fileTrigger) return;
  if (e.key==='Escape'||e.key==='Tab') {
    e.preventDefault(); e.stopImmediatePropagation(); closeFileMenu(true); return;
  }
  if (e.key==='ArrowUp'||e.key==='ArrowDown') {
    e.preventDefault();
    const choices=[...$('#fileMenu').querySelectorAll('button:enabled')];
    const step=e.key==='ArrowUp'?-1:1;
    choices[(choices.indexOf(document.activeElement)+step+choices.length)%choices.length].focus();
  }
},true);
$('#items').addEventListener('scroll',()=>closeFileMenu());
window.addEventListener('resize',()=>closeFileMenu());
