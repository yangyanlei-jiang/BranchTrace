'use strict';
// Session credentials stay in the workbench closure. Never store them in
// layout preferences, a remote URL, the process arguments, or a log.
const GitLabPlugin = (() => {
 async function open(op,{lab,current,call,t,b,bar,input,cancel,update}){
  const remote=current.remotes.find(r=>r.name===current.remote);
  const project=lab?.project||remote?.project||'';
  const title=lab?.mr?'GitLab · !'+lab.mr.id:'GitLab';
  const route=target=>`<p class="gitpreview">${h(current.branch)} → ${h(target)}</p>`;
  if(op==='labDisconnect'){update(null);$('#modal').close();return}
  if(op==='labSetup'||(!lab&&op==='lab')){
   const base=S.data.base.replace(/^[^/]+\//,m=>current.remotes.some(x=>m===x.name+'/')?'':m);
   dialog(t('Link GitLab project','关联 GitLab 项目'),
    `<p>${t('Check the server before entering an API token. The token is kept in this session only.','请先核对服务器，再输入有 API 权限的访问令牌。仅在本次会话中使用。')}</p>`+
    input('glhost',t('HTTPS server','HTTPS 服务器'),lab?.host||'https://'+(remote?.host||'gitlab.com'))+
    input('glproject',t('Namespace / project','命名空间 / 项目'),project)+
    input('gltarget',t('Target branch','合并目标分支'),lab?.target||(/^(HEAD|HEAD~1)$/.test(base)||base===current.branch?'':base))+
    input('gltoken',t('Access token','访问令牌'),'','password')+
    bar(cancel(),b('labConnect',t('Connect','关联'),'primary')));
   return;
  }
  if(op==='labConnect'){
   lab={host:$('#glhost').value.trim(),project:$('#glproject').value.trim(),token:$('#gltoken').value.trim(),target:$('#gltarget').value.trim()};
   const url=new URL(lab.host);
   if(url.protocol!=='https:'||url.username||url.password||url.pathname!=='/'||url.search||url.hash||!lab.token)throw Error(t('Use an HTTPS origin and token.','请使用 HTTPS 服务器地址和令牌。'));
   lab.host=url.origin;
  }
  if(!lab)return;
  const {host,token,target,mr}=lab;
  const api=(action,args={})=>call(action,{host,token,project:lab.project,target,iid:mr?.id,sha:mr?.sha,...args});
  const back=b('labBack',t('Back','返回'));
  if(op==='labNew'){
   dialog(t('Create merge request','创建合并请求'),route(target)+
    input('gltitle',t('Title','标题'),current.branch)+input('glreview',t('Reviewer username (optional)','评审人用户名（可选）'))+
    `<textarea rows="4" id="glnote" placeholder="${t('Description','说明')}"></textarea>`+
    bar(back,b('labCreate',t('Create MR','创建 MR'),'primary')));return;
  }
  if(op==='labNote'){
   dialog(title,`<textarea rows="5" id="glnote" placeholder="${t('Comment','评论')}"></textarea>`+bar(back,b('labComment',t('Post comment','发布评论'),'primary')));return;
  }
  if(op==='labConfirm'&&mr?.ready){
   dialog(title,`<p>${h(project)} · ${h(mr.title)}</p>`+route(target)+
    `<p>${t('Merge remote commit','合并远程提交')} <code>${h(mr.sha)}</code>${t('. Uncommitted changes stay local.','。未提交的内容保留在本地。')}</p>
    <label class="gitline"><input type="checkbox" id="glsquash"> ${t('Squash commits','压缩提交')}</label>`+
    bar(back,b('labMerge',t('Confirm merge','确认合并'),'primary')));return;
  }
  let result;
  if(op==='labCreate'){
   if(!$('#gltitle').value.trim())return;
   result=await api(op,{title:$('#gltitle').value,description:$('#glnote').value,reviewer:$('#glreview').value});
  }else if(op==='labComment'){
   if(!$('#glnote').value.trim())return;
   result=await api(op,{body:$('#glnote').value});toast(t('Comment posted','评论已发布'));
  }else if(op==='labMerge'){result=await api(op,{squash:$('#glsquash').checked})}
  else if(op==='labRetry'){result=await api(op,{pipelineID:mr.pipelineID})}
  else if(op==='labBack')result=lab;
  else result=await api('labRead');
  lab={...lab,...result};update(lab);
  const m=lab.mr;
  const meta=`<p>${h(host)} · ${h(lab.project)}</p>`+route(lab.target);
  const tools=`<div class="gitline">${b('labSetup',t('Change link','更改关联'))}${b('labDisconnect',t('Disconnect','断开'))}<span class="spacer"></span>${b('lab',icon('refresh')+t('Refresh','刷新'))}</div>`;
  if(!m){
   dialog('GitLab',meta+tools+`<p>${t('No open MR for these branches. Push the source branch before creating one.','没有匹配的开放 MR。创建前请先推送源分支。')}</p>`+
    bar(b('push',t('Push','推送')),b('labNew',t('New MR','新建 MR'),'primary')));return;
  }
  const line=(label,text)=>`<div class="gitline gititem">${label}<span class="spacer"></span><b>${h(text)}</b></div>`;
  dialog('GitLab · !'+m.id,meta+`<p><b>${h(m.title)}</b></p>`+tools+
   line(t('State','状态'),m.state)+line(t('Remote commit','远程提交'),m.sha.slice(0,10))+
   line('CI',m.ci||'—')+line(t('Approvals remaining','仍需批准'),m.approvals<0?'—':m.approvals)+
   line(t('Merge checks','合并检查'),m.conflict?tr('合并冲突'):m.status||'—')+
   (!m.synced?`<p>${t('Remote SHA differs from local HEAD. Sync and refresh before merging.','远端提交与本地 HEAD 不一致，请同步后刷新。')}</p>`:'')+
   bar(b('labNote',t('Comment','评论')),m.ci==='failed'?b('labRetry',t('Retry CI','重试 CI')):'',m.state==='opened'?b('labConfirm',t('Merge MR','合并 MR'),'primary',!m.ready):b('close',tr('关闭'))));
 }
 return {open};
})();
