'use strict';
const DeskGit = (() => {
 let root='', enabled=false, current=null, number=0, busy=false, undo, snapshot, diffMode=false;
 let shown=[],activePath='',scope='',queue=Promise.resolve(),lab=null;
 const requests=new Map(), t=(en,zh)=>language==='zh'?zh:en;
 const b=(op,text,cls='',off=false)=>`<button type="button" data-git="${op}" class="${cls}" ${off?'disabled':''}>${text}</button>`;
 const bar=(...actions)=>`<div class="actions">${actions.join('')}</div>`;
 const cancel=()=>b('close',t('Cancel','取消'));
 const input=(id,label,v='',type='text')=>`<label class="gitfield">${label}<input id="${id}" type="${type}" value="${h(v)}" autocomplete="off" spellcheck="false"></label>`;
 function home(){enabled=false;root='';lab=null;current=undo=snapshot=null;diffMode=false;scope='';}
 function call(op,args={}){
  const data=S.data, id=++number;
  const job=queue.then(()=>new Promise((resolve,reject)=>{
   if(!data||S.data!==data||data.root!==root||S.demo||!data.includeWorking||!data.canIncludeWorking||$('#desk').hidden) return reject(Error(t('Refresh this project.','请刷新项目。')));
   requests.set(id,{resolve,reject,data});
   send('workbench',{op,id,root,params:{...args,branch:data.branch,head:data.head,base:data.mergeBase}});
  }));
  queue=job.catch(()=>{});
  return job;
 }
 function receive(m){
  const pending=requests.get(m.id);if(!pending)return;
  requests.delete(m.id);
  if(pending.data!==S.data||pending.data.root!==root)return pending.reject(Error(t('Project changed.','项目已切换。')));
  if(m.error)pending.reject(Error(m.error));else pending.resolve(m.data);
 }
 const gitMessages={
  'Confirm HTTP for this push first.':'请先确认允许本次使用 HTTP 推送。',
  'Protected branch. Push to a feature branch and open a merge request.':'目标分支受保护，请推送到功能分支后创建合并请求。',
  'Git authentication failed. Check your saved credentials or SSH key.':'Git 身份验证失败，请检查已保存的凭据或 SSH 密钥。',
  'Push access denied. Check your project and branch permissions.':'没有推送权限，请核对项目和分支的写入权限。',
  'Server verification failed. Check the certificate or SSH host key.':'服务器验证失败，请核对证书或 SSH 主机密钥。',
  'Cannot reach the Git server. Check the remote address, network and VPN.':'无法连接 Git 服务器，请检查远程地址、网络和 VPN。',
  'Repository unavailable. Check the remote path and read access.':'仓库不可用，请检查远程路径和读取权限。',
  'Unsupported Git transport. Use HTTPS or SSH.':'不支持该 Git 传输协议，请使用 HTTPS 或 SSH。',
  "The remote rejected this push. Check the server's hook and branch rules.":'远端拒绝了这次推送，请检查服务端钩子和分支规则。',
  'The remote branch has new commits. Synchronize it before pushing.':'远端分支有新提交，请先同步后再推送。',
  'Push failed. Check Git credentials, branch permissions, hooks and remote updates.':'推送失败，请检查 Git 凭据、分支权限、钩子和远端更新。',
  'Git timed out. Check the repository before retrying.':'Git 操作超时，请检查远端状态后再重试。',
  'The repository changed. Refresh before continuing.':'仓库状态已变化，请刷新后重试。'
 };
 const fail=e=>{if(root&&!$('#desk').hidden)dialog(t('Git operation stopped','Git 操作已停止'),`<p>${h(t(e.message,gitMessages[e.message]||e.message))}</p>`+bar(b('refresh',t('Refresh','刷新'),'primary')))};
 function mount(){
  if(root!==S.data.root||S.demo)home();
  if(snapshot&&snapshot.branch!==S.data.branch){lab=null;undo=null}
  root=S.data.root;
  const active=enabled&&S.data.includeWorking&&S.data.canIncludeWorking&&!S.demo;
  if(snapshot!==S.data){
   current=null;snapshot=S.data;scope='';shown=[];
   if(active)setTimeout(()=>sync().catch(fail),0);
  }
  $('#gitbar').hidden=S.demo;
  $('#gitbar').innerHTML='';
  if(!S.demo)draw();
  else $('#stagebox').hidden=true;
 }
 async function sync(){
  current=await call('state');draw();detail();
 }
 const active=()=>enabled&&!S.demo&&S.data?.includeWorking&&S.data?.canIncludeWorking;
 function draw(){
  const box=$('#stagebox'), top=$('#gitbar');
  box.hidden=true;
  if(!active()){
   top.hidden=true;
   if(!$('#git-start')&&!S.demo){
    const e=document.createElement('div');e.id='git-start';
    e.innerHTML=b('enable',icon('branch',14)+t('Git workspace','Git 工作台'),'git-outline');
    $('#status').prepend(e);
   }
   return;
  }
  $('#git-start')?.remove();top.hidden=false;
  const lock=$('#status > span:last-child'); if(lock)lock.innerHTML=icon('branch',13)+t('Git enabled','Git 已启用');
  if(!current){top.innerHTML=t('Reading Git status…','正在读取 Git 状态…');return}
  const {staged,working,conflicts,ahead,upstream}=current;
  const total=new Set([...staged,...working].map(x=>x.path)).size;
  const count=n=>`<small>${n}</small>`;
  top.innerHTML=b('track',icon('branch',14)+`<span class="clip">${h(upstream||t('Set upstream','关联上游'))}</span>`,'git-ref')+
   (conflicts.length?b('review',icon('warn',14)+conflicts.length+t(' conflicts',' 个冲突'),'warning'):'')+
   (undo?b('undo',icon('refresh',14)+t('Restore last block','恢复上个块')):'')+
   '<span class="spacer"></span>'+b('commit',icon('commit')+t('Commit','提交')+count(staged.length),'primary',!staged.length||conflicts.length)+
   b('push',icon('up')+t('Push','推送')+count(ahead),'git-outline',!current.head)+b('lab','<i class="labdot"></i>GitLab '+(lab?.mr?'!'+lab.mr.id:'MR'),'git-outline')+
   b('layout',icon('panel',15)+t('Layout','排版'))+b('disable',icon('lock',14), 'quiet');
  box.hidden=false;
  box.innerHTML=`<div class="gitline">${icon('layers',15)}<b>${t('Staging','暂存区')}</b><span class="spacer"></span>${b('review',staged.length+' / '+total+' '+t('files','文件')+icon('next',12))}</div><div class="gitline">${b('unstageAll',t('Unstage all','全部取消暂存'),'',!staged.length)}${b('stageAll',icon('plus',13)+t('Stage all','全部暂存'),'git-outline',!working.length)}</div>`;
 }
 const editable=()=>!S.demo && S.data?.includeWorking && S.data?.canIncludeWorking;
 async function enable(){
  if(active())return true;
  if(!editable()||!(await call('enable')).enabled)return false;
  enabled=true;
  return true;
 }
 function hunkTools(f,index,block){
  if(!editable()||(!block&&(f.status!=='M'||!f.path)))return '';
  const ops={stage:t('Stage hunk','暂存区块'),unstage:t('Unstage hunk','取消暂存区块'),discard:t('Discard hunk','放弃区块'),reverse:t('Reverse','反向修改')};
  const scopes=block?[block.scope]:fileScopes(f);
  const actions=block?.actions || (scopes.length!==1?[]:scopes[0]==='working'?['stage','discard']:scopes[0]==='staged'?['unstage']:[]);
  const key=block?'hunk:'+block.index:'inline:'+index;
  const badge=block?`<small>${tr(fileLocations[block.scope][1])}</small>`:'';
  const buttons=actions.map(a=>b(key+':'+a,ops[a],a==='discard'||a==='reverse'?'git-red':'')).join('');
  const mixed=!block&&scopes.length>1?b('layers',t('View Git hunks','分块操作')):'';
  return badge+`<span class="hunk-tools">${buttons||mixed}</span>`;
 }
 // A combined branch patch is not necessarily applicable to the index. Match
 // the entire displayed hunk to a fresh Git layer before requesting a write.
 async function inlineHunk(index,action){
  const f=S.files.get(activePath), data=S.data;
  if(!f||!await enable())return;
  if(!current)await sync();
  const {blocks}=await call('diff',{path:f.path});
  if(data!==S.data||f.path!==activePath)return;
  const section=f.patch.split(/^@@ /m)[index+1];
  const matches=blocks.filter(x=>x.patch==='@@ '+section && x.scope===fileScopes(f)[0] && x.actions.includes(action));
  if(matches.length!==1)throw Error(t('The hunk differs from the current Git layer. Refresh and review Git hunks.','区块与实时 Git 差异不一致，请刷新后查看分块操作。'));
  return applyHunk(matches[0],action);
 }
 function controls(f){
  if(!current||!active()||!f.changed)return '';
  const has=key=>current[key].some(x=>x.path===f.path);
  const deleted=current.working.some(x=>x.path===f.path&&x.status==='D');
  return `<div class="gitline gitfile">${b('blocks',icon('layers',14)+t('Git hunks','分块操作'),diffMode?'primary':'git-outline')}
  <span class="spacer"></span>${deleted?b('restore',t('Restore file','恢复文件'),'git-red'):''}${has('staged')?b('unstage',t('Unstage file','取消文件暂存')):''}${has('working')?b('stage',t('Stage file','暂存文件'),'git-outline'):''}</div>`;
 }
 async function show(f){
  activePath=f.path;shown=[];
  if(!active()||!current||!f.changed)return;
  const area=$('#detail .codearea');
  if(!diffMode){
   // Mixed files can contain disjoint staged and unstaged edits. Bind only
   // exact matches, leaving overlapping changes in the layer picker.
   if(f.status!=='M'||fileScopes(f).length<2||!area.querySelector('[data-git="layers"]'))return;
   try{
    const {blocks}=await call('diff',{path:f.path});
    if(!area.isConnected||diffMode||!active())return;
    const byPatch=new Map();
    blocks.forEach((x,index)=>byPatch.set(x.patch,byPatch.has(x.patch)?null:{...x,index}));
    const sections=f.patch.split(/^@@ /m);
    shown=blocks;
    for(const trigger of area.querySelectorAll('[data-git="layers"]')){
     const index=Number(trigger.closest('.hunk').dataset.section);
     const block=byPatch.get('@@ '+sections[index+1]);
     if(block?.actions.length)trigger.closest('.hunk-tools').outerHTML=hunkTools(f,index,block);
    }
   }catch{ /* The layer picker can still request the current diff. */ }
   return;
  }
  $('#detail .tabs').hidden=true;
  $('#detail .pages')?.remove();
  area.innerHTML='<div class="notice">'+t('Reading changes…','正在读取改动…')+'</div>';
  const valid=()=>area.isConnected&&diffMode&&active();
  if(['D','?','U','T'].includes(f.status)||f.scopes?.includes('conflict')){
   area.innerHTML=`<div class="notice">${t('Use file actions for this change. Resolve conflicts in your editor first.','此类改动请按文件操作。冲突需要先在编辑器中解决。')}</div>`+patchRows(f,{hunks:[]},true).slice(0,500).map(r=>r()).join('');return;
  }
  try{
   const res=await call('diff',{path:f.path});
   if(!valid())return;
   shown=res.blocks;
   const loc={working:tr('工作区'),staged:tr('已暂存'),committed:tr('已提交')};
   if(!shown.length){
    area.innerHTML=`<div class="notice">${t('Use whole-file actions for this change.','此类改动请按文件操作。')}</div>`+patchRows(f,{hunks:[]},true).slice(0,500).map(r=>r()).join('');return;
   }
   if(!shown.some(x=>x.scope===scope))scope='';
   area.innerHTML='<div class="gitline gitfilters">'+['',...new Set(shown.map(x=>x.scope))].map(k=>b('scope:'+k,loc[k]||t('All','全部'),scope===k?'on':'')).join('')+'</div>'+
    shown.map((x,i)=>{
     if(scope&&scope!==x.scope)return '';
     const lines=patchRows({patch:x.patch,status:'M'},{hunks:[]},true,{...x,index:i});
     return lines.slice(0,501).map(fn=>fn()).join('')+(lines.length>501?'<div class="notice">'+t('Large hunk. Use file actions.','大型改动块请按文件操作。')+'</div>':'');
    }).join('');
  }catch(e){if(valid())area.innerHTML='<div class="notice">'+h(t(e.message,gitMessages[e.message]||e.message))+'</div>'}
 }
 function review(which){
  const items=(key,title,action)=>`<h3>${title} · ${current[key].length}</h3>`+
   current[key].map((x,i)=>`<div class="gitline gititem"><code>${h(x.status)}　${h(x.path)}</code><span class="spacer"></span>${b('item:'+key+':'+i,action)}</div>`).join('');
  const files=items('staged',tr('已暂存'),t('Unstage','取消暂存'));
  if(which==='commit'){
   dialog(t('Commit to','提交至')+' '+current.branch,files+
    `<p>${t('Only staged changes will be committed.','只提交以上文件的暂存内容。')}</p><textarea id="gitmsg" rows="4" maxlength="16000" placeholder="${t('Commit message','提交说明')}"></textarea>`+
    bar(cancel(),b('commitNow',t('Commit locally','提交到本地'),'primary')));
   $('#gitmsg').focus();return;
  }
  dialog(t('Review changes','检查改动'),current.conflicts.map(x=>`<p>${tr('合并冲突')} · ${h(x)}</p>`).join('')+files+
   items('working',tr('工作区'),t('Stage','暂存'))+
   (which==='review'?bar(b('close',tr('关闭'))):bar(cancel(),b(which+'Now',which==='stageAll'?t('Stage all listed changes','暂存以上全部改动'):t('Unstage all','取消全部暂存'),'primary'))));
 }
 function remotePanel(push){
  const {remote,remotes,branch,upstream,commits,ahead,behind}=current;
  if(!remotes.length)return dialog('Git',`<p>${t('Configure one Git remote with a single push URL first.','请先在 Git 中配置单一推送地址的远程仓库。')}</p>`);
  const dest=upstream.startsWith(remote+'/')?upstream.slice(remote.length+1):branch;
  dialog(push?t('Review push','检查推送'):t('Link upstream','关联上游分支'),
   `<div class="push-branch">${icon('branch')}<strong>${h(branch)}</strong><code>${h(current.head.slice(0,10))}</code></div>
   <label class="gitfield">${t('Remote','远程仓库')}<select id="gitremote">${remotes.map(x=>`<option value="${h(x.name)}" ${remote===x.name?'selected':''}>${h(x.name)}　${x.http?'http://':''}${h(x.host+'/'+x.project)}</option>`).join('')}</select></label>`+
   input('dest',t('Destination branch','目标分支'),dest)+
   (push?`<div id="pushOptions"></div><div id="pushCommits">
     <p>${upstream?h(upstream)+' · '+t('Ahead','领先')+' '+ahead+' · '+t('Behind','落后')+' '+behind:t('Recent local commits','本地最近提交')}</p>
     ${commits.map(c=>`<div class="push-commit"><code>${h(c.hash)}</code> ${h(c.subject)}</div>`).join('')}</div>
     <div class="push-http" hidden><strong>${t('Unencrypted connection','未加密连接')}</strong>
       <p>${t('HTTP can expose code and credentials. Prefer HTTPS or SSH.','HTTP 可能泄露代码和凭据，建议改用 HTTPS 或 SSH。')}</p>
       <label class="gitline"><input id="allowHttp" type="checkbox">${t('Allow HTTP for this push only','仅允许本次使用 HTTP 推送')}</label>
     </div>`:'')+
   bar(cancel(),!push&&upstream?b('untrack',t('Unlink','取消关联')):'',b(push?'pushNow':'trackNow',push?t('Confirm push','确认推送'):t('Link','关联'),'primary')));
  if(!push)return;
  const http=$('#allowHttp'),select=$('#gitremote'),target=$('#dest'),submit=$('[data-git="pushNow"]');
  const validate=()=>{submit.disabled=!target.value.trim()||(!$('.push-http').hidden&&!http.checked)};
  const review=()=>{
   const tracking=$('#setTrack')?.checked??!upstream;
   const same=upstream===select.value+'/'+target.value.trim();
   $('#pushOptions').innerHTML=same?
    `<div class="gitline push-linked">${icon('check')}${t('Already tracking','已关联上游')} <bdi>${h(upstream)}</bdi></div>`:
    `<label class="gitline"><input type="checkbox" id="setTrack" ${tracking?'checked':''}>${t('Track this destination after pushing','推送成功后将目标设为上游分支')}</label>
     <small>${upstream?t('Current upstream','当前上游')+' · '+h(upstream):t('Git will use this branch for future pulls.','关联后，Git 默认从该分支拉取。')}</small>`;
   $('#pushCommits').hidden=!!upstream&&!same;
   $('.push-http').hidden=!remotes.find(x=>x.name===select.value)?.http;
   http.checked=false;
   validate();
  };
  select.onchange=target.oninput=review;
  http.onchange=validate;
  review();
 }


 let layout={order:['aside','#canvas','#detail'],widths:[20,42,38],bottom:false,top:false};
 try{const l=JSON.parse(localStorage.getItem('branchtrace-layout'));if(l?.order?.slice().sort().join()===layout.order.slice().sort().join())layout=l}catch{}
 const handles=[$('#split'),document.createElement('div')], panes=$('.panes');
 handles[1].id='split2';panes.append(handles[1]);
 function applyLayout(){
  const grid=[];
  layout.order.forEach((sel,i)=>{
   $(sel).style.order=2*i;
   grid.push('minmax('+(sel==='aside'?205:sel==='#detail'?310:210)+'px,'+layout.widths[i]+'fr)');
   if(i<2){grid.push('0');handles[i].style.order=2*i+1}
  });
  panes.style.setProperty('--git-columns',grid.join(' '));
  $('#desk').classList.toggle('code-first',layout.order.indexOf('#detail')<layout.order.indexOf('#canvas'));
  $('#gitbar').style.order=layout.bottom?1:0;
  $('#status').style.order=2;
  $('#stagebox').style.order=layout.top?-1:0;
  try{localStorage.setItem('branchtrace-layout',JSON.stringify(layout))}catch{}
 }
 handles.forEach((el,i)=>{
  el.onpointerdown=e=>{
   el.setPointerCapture(e.pointerId);
   const w=layout.order.map(s=>$(s).offsetWidth),total=panes.offsetWidth;
   el.onpointermove=ev=>{
    const delta=ev.clientX-e.clientX;
    const n=w.slice();n[i]+=delta;n[i+1]-=delta;
    if(n.some((v,j)=>v<(layout.order[j]==='#detail'?310:210)))return;
    layout.widths=n.map(v=>v*100/total);applyLayout();
   };
  };
  el.onlostpointercapture=()=>{el.onpointermove=null};
 });
 applyLayout();
 function layoutPanel(){
  const labels={'aside':tr('文件'),'#canvas':tr('调用链路'),'#detail':tr('代码详情')};
  dialog(t('Workspace layout','工作台排版'),layout.order.map((s,i)=>`<div data-pane="${i}" draggable="true" class="gitline gititem">⠿　${labels[s]}<span class="spacer"></span>${b('move:'+i+':-1',icon('left'),'',!i)}${b('move:'+i+':1',icon('right'),'',i===2)}</div>`).join('')+
  `<p>${t('Drag rows to reorder. Drag the dividers to resize panels.','拖动行调整三栏顺序，拖动分隔线调整宽度。')}</p>`+
  b('bottom',layout.bottom?t('Move actions to top','操作移至顶部'):t('Move actions to bottom','操作移至底部'),'git-outline')+
  b('top',layout.top?t('Move staging below files','暂存区移至文件下方'):t('Move staging above files','暂存区移至文件上方'),'git-outline')+bar(b('close',t('Done','完成'),'primary')));
  let start=-1;
  document.querySelectorAll('[data-pane]').forEach(el=>{
   el.ondragstart=e=>{start=+el.dataset.pane;e.dataTransfer.setData('text/plain',String(start))};
   el.ondragover=e=>e.preventDefault();
   el.ondrop=e=>{e.preventDefault();if(start>=0)swap(start,+el.dataset.pane)};
  });
 }
 function paneOrder(){return layout.order.join(',')}
 function restoreOrder(saved){
  const order=saved?.split(',');
  if(order?.slice().sort().join()!==layout.order.slice().sort().join())return;
  layout.widths=order.map(s=>layout.widths[layout.order.indexOf(s)]);
  layout.order=order;
  applyLayout();
 }
 function swap(i,j,showDialog=true){
  for(const a of [layout.order,layout.widths])[a[i],a[j]]=[a[j],a[i]];
  applyLayout();
  Settings.save();
  if(showDialog)layoutPanel();
 }
 function swapPanes(){swap(layout.order.indexOf('#canvas'),layout.order.indexOf('#detail'),false)}
 async function write(op,args){
  const result=await call(op,args);
  $('#modal').close();undo=result.undo;scope='';
  toast(result.warning||t('Git operation completed','Git 操作已完成')+(result.hash?' · '+result.hash:''));
  current=null;refresh();
 }
 let pendingWrite;
 function applyHunk(block,action){
  const args={id:block.id,path:activePath,action};
  if(action==='stage'||action==='unstage')return write('hunk',args);
  pendingWrite={data:S.data,op:'hunk',args};
  const discard=action==='discard';
  const label=discard?t('Discard this hunk','放弃区块'):t('Reverse in working tree','在工作区反向修改');
  dialog(label,`<p>${h(activePath)}</p><p>${discard?t('Only these unstaged lines will be restored from the index.','只将这一块未暂存的内容恢复为暂存区版本。'):t('Apply the inverse to this clean file. Commit history stays unchanged.','在未修改的文件上应用反向差异，保留提交历史。')}</p><pre class="gitpreview">${h(block.patch)}</pre>`+
   bar(cancel(),b('confirmWrite',label,discard?'git-danger':'primary')));
 }
 async function singleFile(index,action){
  const file=S.changed[index], data=S.data;
  if(!file)return;
  const path=file.path;
  if(action==='reveal')return send('reveal',{path});
  if(!await enable()||S.data!==data)return;
  if(!current)await sync();
  if(S.data!==data)return;
  const args={path,action,version:current.version};
  if(action==='stage'||action==='unstage')return write('file',args);
  const options={
   discard:[t('Discard file changes','丢弃文件改动'),t('Restore all unstaged edits in this file from the index. This cannot be undone here.','此文件全部未暂存的改动将丢失，已暂存内容保留。此操作无法在应用内撤销。')],
   restore:[t('Restore file','恢复文件'),t('Restore this file from the index.','将从暂存区恢复该文件。')],
   remove:[t('Stop tracking','移除文件'),t('Stage removal from Git. The file stays on disk. Committing this removal deletes it from the repository.','将删除操作加入暂存区，保留磁盘上的文件。提交后仓库将不再跟踪此文件。')],
   ignore:[t('Ignore locally','忽略文件'),t('Add this path to .git/info/exclude for this repository only. The file stays on disk.','将此路径写入当前仓库的 .git/info/exclude，保留本地文件，不修改共享的 .gitignore。')]
  };
  const [label,note]=options[action];
  pendingWrite={data,op:action==='restore'?'restore':'file',args};
  dialog(label,`<p><code>${h(path)}</code></p><p>${note}</p>`+
    bar(cancel(),b('confirmWrite',label,['discard','remove'].includes(action)?'git-danger':'primary')));
 }
 async function handle(code){
  const [op,key,value]=code.split(':'),close=()=>$('#modal').close();
  switch(op){
   case 'close':return close();
   case 'refresh':close();return refresh();
   case 'layers':case 'enable':
    if(!S.data.includeWorking||!S.data.canIncludeWorking)return dialog('Git',`<p>${t('Select your checked-out branch or HEAD on the left and include the working tree.','请将左侧设为当前检出的分支或 HEAD，并勾选包含工作区。')}</p>`);
    if(await enable()){diffMode=true;scope='';await sync()}return;
   case 'disable':home();toolbar();detail();return;
   case 'blocks':diffMode=!diffMode;scope='';return detail();
   case 'scope':scope=key;return detail();
   case 'review':case 'commit':case 'stageAll':case 'unstageAll':return review(op);
   case 'layout':return layoutPanel();
   case 'move':return swap(+key,+key+Number(value));
   case 'top':case 'bottom':layout[op]=!layout[op];applyLayout();return layoutPanel();
   case 'commitNow':{
    const message=$('#gitmsg').value.trim();
    if(!message){$('#gitmsg').focus();return}
    return write('commit',{message,version:current.version});
   }
   case 'stageAllNow':case 'unstageAllNow':return write('all',{action:op==='stageAllNow'?'stage':'unstage',version:current.version});
   case 'item':return write('file',{path:current[key][+value].path,action:key==='staged'?'unstage':'stage',version:current.version});
   case 'stage':case 'unstage':return write('file',{path:activePath,action:op,version:current.version});
   case 'single':return singleFile(+key,value);
   case 'inline':return inlineHunk(+key,value);
   case 'hunk':return applyHunk(shown[+key],value);
   case 'confirmWrite':{
    const request=pendingWrite;pendingWrite=null;
    if(!request||request.data!==S.data||!active())return close();
    return write(request.op,request.args);
   }
   case 'restore':return dialog(t('Restore deleted file?','恢复已删除文件？'),'<p>'+h(activePath)+'</p>'+bar(cancel(),b('restoreNow',t('Restore from index','从暂存区恢复'),'primary')));
   case 'restoreNow':return write('restore',{path:activePath,version:current.version});
   case 'undo':return write('undo',undo);
   case 'track':case 'push':return remotePanel(op==='push');
   case 'trackNow':case 'untrack':case 'pushNow':{
    const remote=$('#gitremote').value,dest=$('#dest').value.trim();
    if(op!=='untrack'&&!dest){$('#dest').focus();return}
    return write(op==='pushNow'?'push':'track',{remote,dest:op==='untrack'?'':dest,track:!!$('#setTrack')?.checked,allowHttp:!!$('#allowHttp')?.checked,pushVersion:current.pushVersion});
   }
   default:if(op.startsWith('lab'))return GitLabPlugin.open(op,{lab,current,call,t,b,bar,input,cancel,update:value=>{lab=value;draw()}});
  }
 }
 $('#modal').addEventListener('close',()=>{pendingWrite=null;if($('#gltoken'))$('#gltoken').value=''});
 document.addEventListener('click',async e=>{
  const button=e.target.closest('[data-git]');
  if(!button||busy||S.busy)return;
  busy=true;button.disabled=true;document.body.classList.add('gitbusy');
  try{await handle(button.dataset.git)}catch(err){fail(err)}
  finally{busy=false;button.disabled=false;document.body.classList.remove('gitbusy')}
 });
 function showFileDiff(){diffMode=false;S.tab='file';detail();}
 return {mount,home,receive,controls,show,showFileDiff,hunkTools,paneOrder,restoreOrder,swapPanes};
})();
