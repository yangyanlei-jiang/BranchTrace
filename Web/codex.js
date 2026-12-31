'use strict';

// Use the comparison patch for a file and the exact rendered scope for a hunk.
const CodexAI = (() => {
  let link={connected:false,auto:true}, accountError='', pending=null, sequence=0;
  let project=null, focus=null, preview=null, failure='', allowAuto=true;
  let movable=true, drag=null;
  const cache=new Map(), hunks=new Map();
  const t=(en,zh)=>lang(en,zh);
  const available=()=>!!window.webkit?.messageHandlers?.branchtrace;
  const busy=()=>pending?'disabled':'';
  const btn=(act,label,cls='')=>`<button data-ai="${act}" class="${cls}" ${busy()}>${label}</button>`;
  const button=()=>`<button data-ai="open" class="ai-trigger" title="${t('Explain all changes in this file with Codex','使用 Codex 解读整个文件的变更理由')}" aria-expanded="false">${icon('sparkle',15)}Codex</button>`;
  function hunk(index,label,patch) {
    hunks.set(String(index),patch);
    return `<button data-ai="hunk" data-hunk="${index}" class="ai-hunk" title="${t('Explain selected code, or this hunk if nothing is selected','解读选中代码，未选中时解读整个改动块')}"><span>${h(label)}</span>${icon('sparkle',13)}Why?</button>`;
  }
  const message=code=>({
    missing:t('Install Codex CLI and make codex available on PATH, then reconnect.','请安装 Codex CLI，将 codex 加入 PATH 后重新连接。'),
    login:t('Sign in to Codex with ChatGPT, then connect again.','请使用 ChatGPT 登录 Codex，然后重新连接。'),
    subscription:t('Use ChatGPT in the CLI or bind an OpenAI API key here.','请在 CLI 中使用 ChatGPT 登录，或在这里绑定 OpenAI API Key。'),
    vault:t('Cannot access the system credential store. Check permissions and retry.','无法访问系统凭据存储，请检查权限后重试。'),
    key:t('Invalid OpenAI API key. Check the key and try again.','OpenAI API Key 无效，请核对后重新绑定。'),
    permission:t('Check the API project and its permissions for Models and Responses.','请检查 API 项目及模型列表读取和 Responses 调用权限。'),
    apiLimit:t('Check API billing or retry after the rate limit resets.','请检查 API 余额或等待请求限频解除。'),
    notes:t('Some lines were missing from the answer. Retry this batch.','模型未完整返回逐行解释，请重试当前批次。'),
    longLine:t('This line is too large to send. Select a smaller fragment.','当前行太长，请选中较短的片段再解读。'),
    account:t('The active Codex account changed. Disconnect and reconnect.','Codex 账号已变化，请断开后重新连接。'),
    identity:t('Unable to identify the active account. Check Codex sign-in.','无法识别当前账号，请检查 Codex 登录状态。'),
    limit:t('Usage limit reached. Refresh usage in Settings.','订阅额度已用尽，请在设置中刷新用量。'),
    upgrade:t('Update Codex CLI and retry.','请更新 Codex CLI 后重试。'),
    model:t('Model unavailable. Refresh the list or choose another model.','模型不可用，请刷新列表或选择其他模型。'),
    busy:t('Wait for the current operation, then retry.','请在当前操作结束后重试。'),
    storage:t('Cannot access the local Codex cache.','无法读写本机 Codex 缓存。'),
    timeout:t('Codex timed out. Try again.','Codex 请求超时，请重试。'),
    invalid:t('Refresh this project before retrying.','请刷新项目后重试。')
  })[code]||t('Codex is unavailable. Check the CLI, sign-in and network.','Codex 暂不可用，请检查 CLI、登录状态和网络。');

  const chosenModel=()=>link.api?Settings.apiModel||link.defaultModel:Settings.model;
  const modelLabel=()=>link.api?link.defaultModel||'OpenAI API':t('Codex default','Codex 默认');
  function modelPicker() {
    const models=link.models||[];
    const name=t('Response model','回答模型'), selected=link.api?Settings.apiModel:Settings.model;
    const missing=selected && !models.some(m=>m.id===selected);
    return `<select class="ai-model" aria-label="${name}" title="${name}" ${busy()}>
      <option value="">${h(modelLabel())}</option>
      ${missing?`<option value="${h(selected)}" selected>${h(selected)} · ${t('unlisted','未列出')}</option>`:''}
      ${models.filter(m=>!link.api||m.id!==link.defaultModel||m.id===selected).map(m=>`<option value="${h(m.id)}" ${m.id===selected?'selected':''}>${h(m.name||m.id)}</option>`).join('')}
    </select>`;
  }
  function settings() {
    if (!available()) return '<p>'+t('Codex is available in the desktop app.','请在桌面应用中使用 Codex。')+'</p>';
    const on=link.connected, api=on&&link.api;
    const refresh=api?t('Refresh models','刷新模型'):t('Refresh limits & models','刷新额度和模型');
    const bind=api?t('Replace key','更换密钥'):t('Bind API key','绑定 API Key');
    const limits=(link.windows||[]).map(w=>{
      const mins=w.minutes, remaining=100-Math.max(0,Math.min(100,w.used));
      const title=!mins?t('Usage','用量'):mins%1440===0?amount(mins/1440,'day','天'):mins%60===0?amount(mins/60,'hour','小时'):amount(mins,'minute','分钟');
      const date=w.reset?new Date(w.reset*1000).toLocaleString(language==='zh'?'zh-CN':'en',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}):'';
      const label=t(remaining+'% remaining','剩余 '+remaining+'%');
      return `<div class="ai-limit"><strong>${title}</strong> · ${label}<progress aria-label="${title} · ${label}" value="${remaining}" max="100"></progress><small>${date?t('Resets ','')+h(date)+t('',' 重置'):''}</small></div>`;
    }).join('');
    const active=pending?.op==='overview' || pending?.op==='explain';
    const action=pending?.op==='connect'?t('Connecting…','正在连接…'):accountError==='login'?t('Sign in with ChatGPT','使用 ChatGPT 登录'):t('Connect Codex','连接 Codex');
    return `<div id="ai-settings">
      <div class="ai-identity">${icon('sparkle',23)}<strong>Codex</strong><span>${api?'OpenAI API':on?'ChatGPT · '+h(link.plan||t('Connected','已连接')):t('Not connected','未连接')}</span>
      <i class="spacer"></i>${on?btn('usage',pending?.op==='usage'?t('Checking…','查询中…'):refresh):btn('connect',action,'primary')}</div>
      <details class="ai-key" ${pending?.op==='bind'||['key','permission','vault'].includes(accountError)?'open':''}>
        <summary>${icon('lock',14)} ${bind}</summary>
        <small>${t('Uses the OpenAI API with separate billing. Binding checks models and turns off automatic overviews. The key is saved in the system credential store.','使用独立计费的 OpenAI API。绑定时验证模型列表，关闭自动概览。密钥保存在系统凭据存储中。')}</small>
        <div class="ai-actions"><input id="ai-key" type="password" aria-label="OpenAI API Key" placeholder="sk-…" autocomplete="off" spellcheck="false" maxlength="2048" ${busy()}>
        ${btn('bind',pending?.op==='bind'?t('Verifying…','验证中…'):t('Verify & bind','验证并绑定'),'primary')}</div>
      </details>
      ${api?`<small>${t('API usage is billed separately. Disconnect to remove the key and reconnect with ChatGPT.','API 单独计费。断开后会删除密钥，可重新连接 ChatGPT。')}</small>`:''}
      ${on&&limits?`<div class="ai-limits">${limits}</div>`:''}
      ${on&&!api&&!limits?`<small>${t('Refresh to check remaining limits. Some plans do not report them.','点击刷新查询剩余额度，部分套餐不提供额度数据。')}</small>`:''}
      ${on?`<label class="pref-row">${t('Response model','回答模型')}${modelPicker()}</label>`:''}
      ${Settings.check('moveReply',t('Allow dragging the reply panel','允许拖动回复框'))}
      ${active?`<div class="ai-loading" role="status">${icon('sparkle',14)}${pending.op==='overview'?t('Loading project overview…','正在加载项目概览…'):t('Reading the change…','正在解读改动…')}</div>`:''}
      ${accountError?`<p class="ai-error" role="alert">${message(accountError)}</p>`:''}
      <label class="pref-check"><input type="checkbox" id="ai-auto" ${allowAuto?'checked':''} ${busy()}>${t('Automatically summarize each project on first open','首次打开每个项目时自动生成概览')}</label>
      <p>${t('When enabled, connecting sends a sample of relative paths, symbols and call relationships for the current and future projects to OpenAI. Summaries are saved locally per project and language.','开启后，连接时会将当前及以后打开的项目的部分相对路径、符号名和调用关系发送至 OpenAI。概览按项目和语言保存在本机。')}</p>
      <p>${t('Codex sends the file diff. Why? sends selected code or the hunk. Line explanations send this scope in batches. Follow-ups include recent turns. Only share authorized code.','Codex 发送文件差异，Why? 发送选区或当前块。逐行解释会按此范围分批发送，追问会附带近期对话。请仅分享有权发送的代码。')}</p>
      ${on&&project?`<details class="ai-overview"><summary>${t('Project overview','项目概览')}</summary>
        ${project.error?`<p class="ai-error">${message(project.error)}</p>`:''}
        ${project.summary?.text?`<div class="ai-result">${h(project.summary.text)}</div>`:''}
        ${project.summary?.stale?`<small>${t('Index changed. Refresh for current context.','索引已变化，请刷新概览。')}</small>`:''}
        ${project.input?`<div class="ai-actions">${btn('refreshOverview',project.summary?.text?t('Refresh overview','刷新概览'):t('Generate overview','生成概览'))}</div>`:''}
      </details>`:''}
      ${on?`<div class="ai-actions">${project?btn('clear',t('Clear project overview','清空项目概览')):''}<span class="spacer"></span>${btn('disconnect',t('Disconnect and clear data','断开并清空数据'))}</div>
        <small>${t('Disconnecting clears local summaries and leaves the CLI signed in.','断开将清空本机概览，不会退出 CLI 登录。')}</small>`:
        `<small>${t('ChatGPT uses your Codex CLI login. API keys work without the CLI.','ChatGPT 订阅复用本机 Codex CLI 登录。绑定 API Key 无需安装 CLI。')}</small>`}
    </div>`;
  }

  const blocked=path=>/(^|\/)(\.env(?:\.|$)|\.ssh\/|\.git\/|\.npmrc$|\.netrc$|id_rsa|credentials?\.|secrets?\.)|\.(?:pem|p12|pfx|key|jks)$/i.test(path);
  function redact(value) {
    return String(value).replace(/-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-]*PRIVATE KEY-----|$)/g,'[redacted]')
      .replace(/\b(?:sk-|gh[pousr]_|github_pat_|glpat-|xox[baprs]-)[\w-]{10,}/g,'[redacted]')
      .replace(/(https?:\/\/)[^\s/]+@/gi,'$1[redacted]@')
      .replace(/((?:password|passwd|api[_-]?key|secret|token|authorization)["']?\s*[:=]\s*)[^\r\n]+/gi,'$1[redacted]');
  }
  const safe=(s,n=150)=>redact(s).slice(0,n);
  // Include unchanged entry points even when this comparison has no diff.
  function outline() {
    const files=[...S.files.keys()].filter(p=>!blocked(p)).sort();
    const languages=new Map(), modules=new Map();
    for(const path of files) {
      const ext=path.split('.').pop().toLowerCase();
      if (/^[a-z0-9]{1,10}$/.test(ext)) languages.set(ext,(languages.get(ext)||0)+1);
      const dir=path.split('/').slice(0,-1).slice(0,2).join('/')||'.';
      modules.set(dir,(modules.get(dir)||0)+1);
    }
    const summary=m=>[...m].sort((a,b)=>b[1]-a[1]).slice(0,24).map(([k,v])=>[safe(k,90),v]);
    const examples=[];
    for(const {entry:node,calls} of S.graph.sample || []) {
      if (blocked(node.path)) continue;
      examples.push([safe(node.path),safe(labelNode(node)),calls.filter(n=>!blocked(n.path)).map(n=>safe(labelNode(n),80))]);
      if (examples.length>=32) break;
    }
    return JSON.stringify({indexedFiles:files.length,extensions:summary(languages),directories:summary(modules),entryAndCalls:examples});
  }
  // Reserve space under the helper's 160 kB JSON limit for paths, overview
  // and follow-up turns. Sample across the patch instead of losing later hunks.
  const encoder=new TextEncoder();
  const bytes=text=>encoder.encode(text).length;
  function diffExcerpt(patch) {
    const text=redact(patch.replaceAll('\r\n','\n'));
    const budget=115000;
    if (bytes(JSON.stringify(text))<=budget) return {excerpt:text,truncated:false};
    const parts=text.split(/^(?=@@ -\d)/m);
    const cost=parts.map(s=>bytes(JSON.stringify(s)));
    let remaining=budget, left=parts.length;
    for (const i of parts.keys()) {
      // Small hunks fit intact and do not use the space of larger hunks.
      if (cost[i]<=remaining/left) { remaining-=cost[i]; left--; cost[i]=0; }
    }
    const share=Math.floor(remaining/Math.max(1,left));
    const clip=(s,n)=>s.slice(0,n)+'\n…\n'+s.slice(-n);
    const excerpt=share<48?clip(text,9000):parts.map((s,i)=>{
      if (!cost[i]||cost[i]<=share) return s;
      let n=Math.floor(share/2);
      while (n>1 && bytes(JSON.stringify(clip(s,n)))>share) n=Math.floor(n/2);
      return clip(s,n);
    }).join('\n');
    return {excerpt,truncated:true};
  }
  // Intersect the selection with each code cell. Copying the entire DOM range
  // could include gutters, toolbar text, replies or unselected parts of a line.
  function selectedPatch(button) {
    const selection=window.getSelection(), area=button.closest('.codearea');
    if (!area || !selection?.rangeCount || selection.isCollapsed) return null;
    const range=selection.getRangeAt(0);
    if (!range.intersectsNode(area)) return null;
    const lines=[],numbers=[],blocks=[];
    let header, matches=false;
    for (const row of area.children) {
      if (row.matches('.hunk')) { header=row; continue; }
      if (!row.matches('.code-row') || !range.intersectsNode(row)) continue;
      const code=row.querySelector('code');
      if (!code || !range.intersectsNode(code)) continue;
      const part=document.createRange();
      part.selectNodeContents(code);
      if (range.compareBoundaryPoints(Range.START_TO_START,part)>0)
        part.setStart(range.startContainer,range.startOffset);
      if (range.compareBoundaryPoints(Range.END_TO_END,part)<0)
        part.setEnd(range.endContainer,range.endOffset);
      const text=part.toString();
      if (!text) continue;
      if (header?.contains(button)) matches=true;
      const sign=row.classList.contains('del')?'-':row.classList.contains('add')?'+':' ';
      lines.push(sign+text);
      numbers.push(Number(row.dataset.line));
      blocks.push(row.dataset.diffBlock);
    }
    // Never broaden an unrelated selection to the whole clicked block.
    if (!lines.length) return null;
    return matches?{text:lines.join('\n'),numbers,blocks}:'';
  }
  function context(index,selection) {
    const n=S.index.get(S.selected), f=n&&S.files.get(n.path);
    if (!f || blocked(f.path) || (f.oldPath && blocked(f.oldPath))) return null;
    const file=index==null;
    const patch=file?f.patch:selection?.text??hunks.get(index);
    if (!patch?.trim()) return null;
    if (selection) {
      const payload={file:safe(f.path,400),view:'selection',hunk:Number(index)+1,...diffExcerpt(patch)};
      return {location:t('Selection','选中代码'),selection:true,numbers:selection.numbers,blocks:selection.blocks,patch,path:f.path,hunk:index,
        truncated:payload.truncated,input:JSON.stringify(payload,null,2)};
    }
    const payload={file:safe(f.path,400),view:file?'file':'hunk',...diffExcerpt(patch)};
    let location=t('File changes','文件变更');
    if (file) {
      payload.scope='File-wide diff across all methods';
      payload.hunkCount=(patch.match(/^@@ -\d/gm)||[]).length;
    } else {
      payload.hunk=Number(index)+1;
      location=t('Hunk ','改动块 ')+payload.hunk;
      const layers=$('#detail .tabs')?.hidden;
      if (layers) payload.scope=$('.gitfilters .on')?.dataset.git||'git layers';
      else if (S.tab!=='file' && n.kind!=='file') {
        const neighbors=(edges,key)=>(edges||[]).slice(0,8).map(e=>S.index.get(e[key])).filter(v=>v&&!blocked(v.path))
          .map(v=>safe(labelNode(v)+' · '+v.path+':'+v.line,170));
        payload.method=safe(nodeTitle(n));payload.declarationLine=n.line;
        payload.callers=neighbors(S.incoming.get(n.id),'from');
        payload.calls=neighbors(S.out.get(n.id),'to');
      }
    }
    if (project?.summary?.text && !project.summary.stale) payload.overview=safe(project.summary.text,1600);
    return {location,path:f.path,patch,hunk:index,truncated:payload.truncated,input:JSON.stringify(payload,null,2)};
  }

  function request(op,params={},question='',batch=null) {
    if (pending||!available()) return;
    const id=++sequence;
    if (op==='explain'||op==='overview') params.model=chosenModel();
    pending={id,op,project,input:op==='explain'?preview.input:params.input,question,model:params.model,batch};
    send('codex',{op,id,params:{...params,api:!!link.api,root:project?.data.root||'',language}});
    draw(op==='explain');
  }
  function explain() {
    // Only the currently open reply can wait for the single native runner.
    if (!link.connected || !project || !preview) return;
    preview.queued=false;
    if (cache.has(preview.input) || (pending?.project===project && pending.input===preview.input)) return;
    if (pending) preview.queued=true;
    else request('explain',{input:preview.input});
  }
  function ensureOverview() {
    if (!link.connected || !project || pending || project.checked) return;
    project.input??=outline();
    project.checked=true;
    request('overview',{input:project.input});
  }
  function visit() {
    if (!available()||S.demo||!S.data?.root) {leave();return;}
    if (project?.data===S.data && project.lang===language) return;
    leave();
    project={data:S.data,lang:language,input:link.connected?outline():null};
    ensureOverview();
  }
  function leave() {
    endDrag();
    $('#detail')?.classList.remove('ai-reading');
    project=focus=preview=null;
    showAnnotations();
    failure='';
    hunks.clear();
    $('#codex-reply')?.remove();
    cache.clear();
  }
  function receive({id,data,error}) {
    if (!pending||pending.id!==id) return;
    const prev=pending;
    pending=null;
    const {op}=prev;
    if (prev.batch) {
      if (prev.project===project && prev.batch.owner===preview) {
        finishBatch(prev.batch,data?.text,error);
        if (pending) return;
      }
      ensureOverview();
      if (preview?.queued && !pending) explain();
      return draw(prev.batch.owner===preview);
    }
    if (op==='overview' || op==='explain' || op==='clear') {
      if (project && project===prev.project) {
        if (op==='explain') {
          if (error && preview?.input===prev.input) failure=error;
          if (data?.text) {
            const history=prev.question?(cache.get(prev.input)||[]):[];
            history.push({question:prev.question,text:data.text,model:prev.model});
            cache.delete(prev.input);
            if (cache.size>=32) cache.delete(cache.keys().next().value);
            cache.set(prev.input,history.slice(-12));
            if (preview?.input===prev.input) preview.draft='';
          }
        } else if (op==='clear') {
          if(!error) {project.summary=null;cache.clear();preview=null;}
          accountError=error||'';
        } else {
          if (!error) {
            project.summary=data;
            // Include the overview when a block was opened while it was loading.
            if (preview?.queued && !preview.selection && data?.text && !data.stale) {
              const payload=JSON.parse(preview.input);
              payload.overview=safe(data.text,1600);
              preview.input=JSON.stringify(payload,null,2);
            }
          }
          project.error=error;
        }
      }
    } else {
      accountError=error||'';
      if (data) {
        if (op==='disconnect'||op==='connect'||op==='bind') {
          link={};cache.clear();preview=null;
          if (op==='bind') Settings.setModel('',true);
          if (project) {project.summary=null;project.error='';project.checked=false;project.input=op!=='disconnect'?outline():null;}
        }
        Object.assign(link,data);
        if (op==='usage') {link.windows=data.windows||[];link.models=data.models||[];}
        if (op==='auto' && link.auto && project && !project.summary?.text) project.checked=false;
      }
      allowAuto=!link.connected||link.auto;
    }
    if (op==='state' && link.connected) return request('usage');
    ensureOverview();
    if (preview?.queued && !pending) explain();
    draw(op==='explain' && prev.project===project && prev.input===preview?.input);
  }
  function init() {request('state');}
  function detail(layersReady=false) {
    const key=JSON.stringify([S.selected,S.tab,page,$('#detail .tabs')?.hidden,layersReady]);
    if (focus!==key) {
      focus=key;
      const sameView=preview?.lines?.view===lineView();
      const changed=preview?.showLines ? !sameView : preview?.hunk!=null;
      if (changed || preview?.path!==S.index.get(S.selected)?.path) preview=null;
    }
    draw();
  }
  function endDrag(e) {
    if (!drag || (e?.pointerId!=null && e.pointerId!==drag.id)) return;
    const {box,id}=drag;
    drag=null;
    box.classList.remove('ai-dragging');
    if (box.hasPointerCapture(id)) box.releasePointerCapture(id);
  }
  function placeReply(box) {
    const point=preview.point;
    box.classList.toggle('ai-detached',!!point);
    if (point) {
      box.style.width=point.width+'px';
      box.style.setProperty('--reply-x',Math.round(point.x)+'px');
      box.style.setProperty('--reply-y',Math.round(point.y)+'px');
    } else {
      box.style.removeProperty('width');
      box.style.removeProperty('--reply-x');
      box.style.removeProperty('--reply-y');
    }
  }
  function resetReply() {
    endDrag();
    if (!preview?.point) return;
    delete preview.point;
    const box=position();
    if (preview.hunk!=null) box?.scrollIntoView({block:'nearest',inline:'nearest'});
  }
  function setMovable(enabled) {
    if (movable===enabled) return;
    movable=enabled;
    if (!enabled) resetReply();
    const header=$('#codex-reply header');
    if (header) setupHeader(header);
  }
  function setupHeader(header) {
    header.classList.toggle('ai-movable',movable);
    if (movable) header.title=t('Drag to move · Double-click to reset','拖动标题栏可移动回复框，双击可复位');
    else header.removeAttribute('title');
  }
  const grip=e=>e.target.closest('#codex-reply header.ai-movable') && !e.target.closest('button,select,input,a');
  document.addEventListener('dblclick',e=>{
    if (grip(e)) resetReply();
  });
  document.addEventListener('pointermove',e=>{
    if (!drag || drag.id!==e.pointerId) return;
    const {box,rect,x,y}=drag;
    if (drag.preview!==preview || !box.isConnected) return endDrag();
    const dx=e.clientX-x, dy=e.clientY-y;
    if (!drag.moving) {
      if (Math.hypot(dx,dy)<4) return;
      drag.moving=true;
      box.classList.add('ai-dragging');
      box.setPointerCapture(e.pointerId);
    }
    preview.point={x:rect.left+dx,y:rect.top+dy,width:rect.width};
    placeReply(box);
  });
  for (const event of ['pointerup','pointercancel','lostpointercapture']) document.addEventListener(event,endDrag);
  window.addEventListener('blur',endDrag);

  // A file reply overlays the viewer without moving the code. A hunk reply
  // follows its rows as the user scrolls and leaves the changed lines visible.
  function position() {
    const trigger=$('.ai-trigger');
    if (trigger) {
      trigger.setAttribute('aria-expanded',String(!!preview && preview.hunk==null));
      trigger.classList.toggle('ai-working',pending?.op==='explain' && pending.project===project);
    }
    const index=preview?.hunk;
    const area=$('#detail .codearea');
    area?.querySelectorAll('.ai-hunk[aria-expanded=true]').forEach(el=>el.setAttribute('aria-expanded','false'));
    const anchor=index!=null && area?.querySelector(`.ai-hunk[data-hunk="${index}"]`);
    let box=$('#codex-reply');
    if (drag && (drag.preview!==preview || drag.box!==box)) endDrag();
    if (preview?.showLines && anchor) anchor.setAttribute('aria-expanded','true');
    if (!preview || preview.showLines || !area || (index!=null && !anchor)) {
      endDrag();
      box?.remove();
      return;
    }
    if (!box) {
      box=document.createElement('section');
      box.id='codex-reply';
      box.className='ai-float';
      box.setAttribute('role','region');
    }
    box.setAttribute('aria-label',preview.location);
    box.classList.toggle('ai-file',!anchor);
    placeReply(box);
    if (anchor) {
      anchor.setAttribute('aria-expanded','true');
      let end=anchor.closest('.hunk');
      while(end.nextElementSibling?.classList.contains('code-row')) end=end.nextElementSibling;
      if (end.nextElementSibling!==box) end.after(box);
    } else if (box.parentElement!==$('#detail')) $('#detail').append(box);
    return box;
  }

  function payloadFor(question) {
    if (!question) return preview.input;
    const history=cache.get(preview.input).slice(-4).map(turn=>({
      question:safe(turn.question,1000),answer:safe(turn.text,2400)
    }));
    const payload={...JSON.parse(preview.input),history,question};
    let input=JSON.stringify(payload,null,2);
    while (bytes(input)>160000 && history.length) {
      history.shift();
      input=JSON.stringify(payload,null,2);
    }
    return input;
  }
  function followUp() {
    if (pending || !cache.has(preview?.input)) return;
    const question=safe(preview.draft||'',1000).trim();
    if (!question) return;
    failure='';
    preview.showLines=false;
    request('explain',{input:payloadFor(question)},question);
  }
  // Track comments and wrapped declarations independently on each side of a diff.
  function hasLogic(code,state,ext) {
    let s=code.trim();
    if (state.comment) {
      const end=s.indexOf(state.comment);
      if (end<0) return false;
      s=s.slice(end+state.comment.length).trim();
      state.comment='';
    }
    if (s.startsWith('/*') || s.startsWith('<!--')) {
      const close=s.startsWith('/*')?'*/':'-->';
      const end=s.indexOf(close);
      if (end<0) {state.comment=close;return false;}
      s=s.slice(end+close.length).trim();
    }
    if (/^(?:\/\/|\*\/|#!)/.test(s) || (/^(php|py)$/.test(ext) && s.startsWith('#'))) return false;
    if (/^\*(?:\s|$)/.test(s) && ext!=='go') return false;
    if (ext==='py' && /^(?:"""|''')/.test(s)) {
      if (s.indexOf(s.slice(0,3),3)<0) state.comment=s.slice(0,3);
      return false;
    }
    s=s.replace(/(?:\/\/.*|\/\*.*\*\/)\s*$/,'').trim();
    if (state.importEnd) {
      if (s.includes(state.importEnd)) state.importEnd='';
      return false;
    }
    const inlineBody=/\{\s*[^}\s]/.test(s) || (ext==='py' && /\)\s*(?:->[^:]+)?:\s*\S/.test(s));
    if (state.params) {
      if (!s.includes(')')) return false;
      state.params=false;
      return inlineBody;
    }
    if (!s || /^[\s{}()[\],;]+$/.test(s) || /^(?:<\?php|\?>|declare\s*\(strict_types\s*=\s*[01]\);?)$/i.test(s)) return false;
    if (ext==='go' && /^(?:import|const|var)\s*\($/.test(s)) {
      if (s.startsWith('import')) state.importEnd=')';
      return false;
    }
    if (/^(?:import\s+(?!\()|from\s+\S+\s+import\s+|use\s+|package\s+|namespace\s+)/.test(s)) {
      if (s.endsWith('{') && /^(?:import|use\s+[\\\w])/.test(s)) state.importEnd='}';
      if (s.endsWith('(')) state.importEnd=')';
      return false;
    }
    const decl=s.replace(/^(?:(?:export|default|public|protected|private|static|final|abstract|async|readonly|override|declare)\s+)+/,'');
    if (/^(?:class|interface|trait|enum|type|struct)\s+\w/.test(decl) && !/\{\s*\S/.test(decl)) return false;
    if (/^(?:const|let|var)\s+\w+\s*=\s*(?:async\s+)?(?:\([^()]*\)|\w+)\s*=>\s*\{$/.test(decl)) return false;
    const signature=/^(?:function\s+&?|def\s+|func\s+(?:\([^)]*\)\s*)?)[\w$]+\s*\(/.test(decl)
      || (ext==='java' && !/^(?:return|throw|new)\b/.test(decl) && /^[\w.$<>\[\],?]+\s+\w+\s*\(/.test(decl))
      || (/^(?:[cm]?[jt]sx?|vue)$/.test(ext) && !/^(?:if|while|for|switch|catch|with)\b/.test(decl) && /^[\w$]+\s*\([^)]*\)\s*(?::[^{}]+)?\s*\{\s*$/.test(decl));
    if (signature) {
      state.params=!decl.includes(')');
      return inlineBody;
    }
    // Literal initializers are declarations. Preserve calls and computed assignments.
    const field=/^(?:const|let|var)\s+/.test(decl) || (ext==='php' && decl!==s && /^(?:[?\w\\|]+\s+)?\$\w+/.test(decl))
      || (ext==='java' && !/^(?:return|throw|new)\b/.test(decl) && /^[\w.$<>\[\]]+\s+\w+\s*[;=]/.test(decl));
    if (field) {
      const equals=decl.indexOf('=');
      if (equals<0 || /^(?:null|nil|true|false|-?\d+(?:\.\d+)?|"[^"$]*"|'[^']*'|\[\s*\]|\{\s*\})\s*;?$/i.test(decl.slice(equals+1).trim())) return false;
    }
    return true;
  }

  // Assign line numbers locally so even identical lines and deletions stay aligned.
  function lineRows() {
    let before,after,secret=false,selected=0,oldSide={},newSide={};
    const ext=preview.path.split('.').pop().toLowerCase();
    const rows=[];
    for (const line of preview.patch.replaceAll('\r\n','\n').split('\n')) {
      if (!preview.selection) {
        const header=/^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line);
        if (header) {before=+header[1];after=+header[2];oldSide={};newSide={};continue;}
        if (before==null) continue;
      }
      const sign=line[0];
      if (!['+','-',' '].includes(sign)) continue;
      const number=preview.selection?preview.numbers[selected++]:sign==='-'?before:after;
      if (!preview.selection) {
        if (sign!=='+') before++;
        if (sign!=='-') after++;
      }
      if (/-----BEGIN [^-]*PRIVATE KEY-----/.test(line)) secret=true;
      const code=secret?'[redacted]':redact(line.slice(1));
      if (/-----END [^-]*PRIVATE KEY-----/.test(line)) secret=false;
      const oldLogic=sign!=='+' && hasLogic(code,oldSide,ext);
      const newLogic=sign!=='-' && hasLogic(code,newSide,ext);
      if (oldLogic || newLogic) {
        const block=preview.selection?preview.blocks[selected-1]:preview.hunk;
        rows.push({id:rows.length+1,number,sign,code,block});
      }
    }
    return rows;
  }
  function lineView() {
    return JSON.stringify([S.selected,S.tab,$('#detail .tabs')?.hidden,$('.gitfilters .on')?.dataset.git]);
  }
  function nextBatch() {
    if (pending) return;
    // A file explanation includes all hunks, even when opened from a method or source view.
    if (preview.hunk==null && (S.tab!=='file'||$('#detail .tabs')?.hidden)) DeskGit.showFileDiff();
    preview.showLines=true;
    const state=preview.lines??={rows:lineRows(),done:0,notes:new Map(),view:lineView(),page};
    state.error='';
    const rows=state.rows.slice(state.done,state.done+32);
    if (!rows.length) return draw(true);
    const payload={view:'lines',scope:preview.selection?'selection':preview.hunk==null?'file':'hunk',file:safe(preview.path,400),rows};
    while (rows.length>1 && bytes(JSON.stringify(payload))>155000) rows.pop();
    const input=JSON.stringify(payload);
    if (bytes(input)>160000) {
      state.error='longLine';
      return draw(true);
    }
    request('explain',{input},'',{owner:preview,rows});
  }
  function finishBatch(batch,text,error) {
    const state=preview.lines;
    if (error) {state.error=error;return;}
    try {
      const notes=JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/gi,''));
      const byID=new Map(notes.map(n=>[n.id,n.note]));
      if (notes.length!==batch.rows.length || !batch.rows.every(r=>typeof byID.get(r.id)==='string' && byID.get(r.id).trim())) {
        state.error='notes';
        return;
      }
      for (const row of batch.rows) state.notes.set(noteKey(row.block,row.sign,row.number),byID.get(row.id).trim());
    } catch {state.error='notes';return;}
    state.done+=batch.rows.length;
    if (preview.showLines && state.done<state.rows.length) nextBatch();
  }
  // The same number can refer to an addition and a deletion, or to separate
  // Git layers. Use the original diff block and side, never the visible index.
  function noteKey(block,sign,number) {
    return [preview.hunk==null?'':block,sign,number].join(':');
  }
  function showAnnotations() {
    const area=$('#detail .codearea');
    if (!area) return;
    const state=preview?.showLines && preview.lines;
    const bar=$('#ai-linebar');
    if (!state) {
      bar?.remove();
      area.classList.remove('with-notes');
      area.querySelectorAll('.ai-inline').forEach(el=>el.remove());
      return;
    }
    const {rows,done,notes,error}=state;
    const running=pending?.batch?.owner===preview;
    const back=running?t('Stop after batch','本批后停止'):t('Back to answer','返回回答');
    const status=error?message(error):!rows.length?t('No executable lines to explain.','没有需要逐行解释的逻辑。'):
      (running?t('Explaining','解读中'):t('Line by line','逐行解释'))+' · '+done+' / '+rows.length;
    const tools=bar||document.createElement('div');
    tools.id='ai-linebar';
    tools.innerHTML=`${icon('sparkle',14)}<span role="status" class="${error?'ai-error':''}">${h(status)}</span>
      ${error&&error!=='longLine'?btn('lines',t('Retry','重试')):''}
      <span class="spacer"></span><button data-ai="back">${back}</button>
      <button data-ai="close" aria-label="${tr('关闭')}" title="${tr('关闭')}">${icon('close',14)}</button>`;
    if (!bar) area.before(tools);
    area.classList.toggle('with-notes',done>0);
    for (const line of area.querySelectorAll('.code-row')) {
      const sign=line.classList.contains('del')?'-':line.classList.contains('add')?'+':' ';
      const note=notes.get(noteKey(line.dataset.diffBlock,sign,line.dataset.line));
      let cell=line.querySelector('.ai-inline');
      if (!note) {cell?.remove();continue;}
      if (!cell) {
        cell=document.createElement('span');
        cell.className='ai-inline';
        cell.setAttribute('role','note');
        line.append(cell);
      }
      cell.textContent=note;
    }
    if (done && !state.revealed) {
      const first=area.querySelector('.ai-inline');
      if (first) {
        first.parentElement.scrollIntoView({block:'nearest',inline:'nearest'});
        state.revealed=true;
      }
    }
  }
  function conversation(turns,loading) {
    const title=t('Ask about this code…','继续追问这段代码…');
    const sendTitle=t('Send follow-up with this code and recent replies','发送追问，附带本段代码及最近的对话');
    const retry=t('Regenerate explanation','重新生成解读');
    const answer=`<div class="ai-body" aria-live="polite">
      ${turns.map(turn=>`${turn.question?`<div class="ai-question">${h(turn.question)}</div>`:''}
        <div class="ai-result">${h(turn.text)}</div>`).join('')}
      ${loading?`<div class="ai-question">${h(pending.question)}</div><div class="ai-loading">${icon('sparkle',14)}${t('Thinking…','思考中…')}</div>`:''}
      ${failure?`<p class="ai-error">${message(failure)}</p>`:''}
      <div class="ai-foot"><details><summary>${t('Request data','发送内容')}</summary><pre>${h(payloadFor(safe(preview.draft||'',1000).trim()))}</pre></details>
        <button class="ai-lines" data-ai="lines" ${busy()} title="${t('Explain the logic, skipping comments and declarations','只解释实际逻辑，跳过注释和纯声明')}">${icon('layers',13)}${t('Line by line','逐行解释')}</button>
        <span class="spacer"></span><small>${h(turns.at(-1).model||modelLabel())}</small>
        <button data-ai="send" title="${retry}" aria-label="${retry}" ${busy()}>${icon('refresh',13)}</button></div>
    </div>`;
    return answer+`<div class="ai-composer">
      <textarea id="ai-question" maxlength="1000" rows="1" placeholder="${title}" aria-label="${title}" title="${t('Enter to send, Shift+Enter for a new line','回车发送，Shift+回车换行')}" ${busy()}>${h(preview.draft||'')}</textarea>
      <button data-ai="ask" aria-label="${sendTitle}" title="${sendTitle}" ${pending||!preview.draft?.trim()?'disabled':''}>${icon('send',16)}</button>
    </div>`;
  }
  function draw(reveal=false) {
    const prefs=$('#ai-settings');
    if (prefs) {
      const expanded=prefs.querySelector('.ai-overview')?.open;
      prefs.outerHTML=settings();
      const overview=$('#ai-settings .ai-overview');
      if (overview) overview.open=!!expanded;
    }
    const loading=pending?.op==='explain' && project===pending.project && pending.input===preview?.input &&
      (!pending.batch || (pending.batch.owner===preview && preview.showLines));
    $('#detail')?.classList.toggle('ai-reading',!!loading);
    showAnnotations();
    const box=position();
    if (!box) return;
    const turns=cache.get(preview.input);
    let body;
    if (turns && (!loading || pending.question || pending.batch)) {
      body=conversation(turns,loading);
    } else if (failure) {
      body=`<div class="ai-body"><p class="ai-error">${message(failure)}</p>
          ${btn('send',t('Retry','重试'),'primary')}</div>`;
    } else {
      const text=preview.queued?t('Waiting for Codex…','等待 Codex 响应…'):preview.hunk==null?
        t('Reading all changes in this file…','正在解读整个文件的改动…'):preview.selection?t('Reading selected code…','正在解读选中代码…'):t('Reading this hunk…','正在解读当前块…');
      body=`<div class="ai-body" aria-live="polite"><div class="ai-loading">${icon('sparkle',14)}${text}</div></div>`;
    }
    box.innerHTML=`<header><strong>${icon('sparkle',15)}${h(preview.location)}</strong>
      <span class="spacer"></span>${modelPicker()}
      <button data-ai="prefs" title="${t('Subscription','订阅管理')}">${icon('settings',14)}</button>
      <button data-ai="close" title="${tr('关闭')}">${icon('close',15)}</button></header>
      ${preview.hunk==null?`<small class="ai-filename clip" title="${h(preview.path)}">${h(preview.path)}</small>`:''}
      ${preview.truncated&&!preview.showLines?`<small class="ai-sample">${t('The summary uses excerpts. Line by line sends the full scope in batches.','简要回答仅使用采样片段。逐行解释会分批发送完整范围。')}</small>`:''}${body}`;
    setupHeader(box.querySelector('header'));
    const scroll=box.querySelector('.ai-body');
    if (turns && (turns.length>1||loading||failure)) scroll.scrollTop=scroll.scrollHeight;
    if (preview.hunk!=null && reveal && !preview.point) box.scrollIntoView({block:'nearest',inline:'nearest'});
  }
  document.addEventListener('input',e=>{
    if (e.target.id!=='ai-question') return;
    const field=e.target;
    preview.draft=field.value;
    field.style.height='auto';
    field.style.height=Math.min(86,field.scrollHeight)+'px';
    $('[data-ai=ask]').disabled=!!pending||!field.value.trim();
    const pre=$('#codex-reply pre');
    if (pre) pre.textContent=payloadFor(safe(field.value,1000).trim());
  });
  document.addEventListener('keydown',e=>{
    if (e.target.id==='ai-key' && e.key==='Enter' && !e.isComposing) {
      e.preventDefault();
      return $('[data-ai=bind]')?.click();
    }
    if (!preview || e.isComposing || document.querySelector('dialog[open]')) return;
    if (e.key==='Escape') {
      e.preventDefault();e.stopImmediatePropagation();
      preview=null;draw();
    } else if (e.target.id==='ai-question' && e.key==='Enter' && !e.shiftKey) {
      e.preventDefault();followUp();
    }
  },true);
  // Native button focus can clear a drag selection before click fires.
  document.addEventListener('mousedown',e=>{
    if (e.button===0 && e.target.closest('.ai-hunk')) e.preventDefault();
  },true);
  document.addEventListener('pointerdown',e=>{
    if (!preview) return;
    if (!drag && e.button===0 && e.isPrimary && grip(e)) {
      e.preventDefault();
      const box=$('#codex-reply');
      drag={box,preview,id:e.pointerId,rect:box.getBoundingClientRect(),x:e.clientX,y:e.clientY};
    } else if (!preview.showLines && !preview.point && preview.hunk==null && !e.target.closest('#codex-reply,.ai-trigger,dialog,#graphhead,#split,#split2')) {
      preview=null;
      draw();
    }
  });
  document.addEventListener('change',e=>{
    if (e.target.matches('.ai-model')) {
      Settings.setModel(e.target.value,link.api);
      draw();
      return;
    }
    if (e.target.id!=='ai-auto') return;
    allowAuto=e.target.checked;
    if (link.connected) request('auto',{auto:allowAuto});
  });
  document.addEventListener('click',e=>{
    const el=e.target.closest('[data-ai]');
    if (!el) return;
    const act=el.dataset.ai;
    if (act==='bind') {
      const field=$('#ai-key'),key=field.value.trim();
      field.value='';
      if (!key) return field.focus();
      return request('bind',{key});
    }
    if (act==='connect') return request('connect',{auto:allowAuto,login:accountError==='login'});
    if (['disconnect','usage','clear'].includes(act)) return request(act);
    if (act==='prefs'||!link.connected) return Settings.open('subscription');
    if (act==='ask') return followUp();
    if (act==='lines') return nextBatch();
    if (act==='back') {
      if (preview.hunk!=null && page!==preview.lines.page) window.detail(preview.lines.page);
      preview.showLines=false;
      return draw(true);
    }
    if (act==='refreshOverview') return request('overview',{refresh:true,input:project.input});
    if (act==='send' && preview) {
      delete preview.lines;
      failure='';
      return request('explain',{input:preview.input});
    }
    if (act==='close') {
      preview=null;
      return draw();
    }
    if (act!=='open' && act!=='hunk') return;
    const selection=act==='hunk'?selectedPatch(el):null;
    if (selection==='') return toast(t('Click Why? on the selected hunk.','请点击选中代码所在块的 Why?'));
    const next=context(el.dataset.hunk,selection);
    if (el.getAttribute('aria-expanded')==='true' && next?.input===preview?.input) {
      preview=null;
      return draw();
    }
    failure='';
    preview=next;
    if (preview) explain();
    else toast(t('No shareable diff for this file.','当前文件没有可发送的文本差异。'));
    draw(true);
  });
  return {init,receive,visit,leave,button,hunk,settings,detail,setMovable,resetHunks:()=>hunks.clear()};
})();
