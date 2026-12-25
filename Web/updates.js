'use strict';
// All release links, package selection, verification and installation stay native.
const Updater = (() => {
  const panel = $('#updater'), notice = $('#update-notice');
  let phase='idle', release=null, received=0, reason='', cancelling=false;
  const active=()=>['downloading','verifying','installing'].includes(phase);
  const size=n=>((n||0)/1048576).toFixed(1)+' MB';
  const button=(action,label,cls='')=>`<button data-update="${action}" class="${cls}">${label}</button>`;
  function notes(body) {
    // Extract plain text, never interpret remote release notes as HTML or actions.
    const parts=(body||'').split(/^##\s+中文说明.*$/mi);
    const local=(language==='zh' && parts[1] || parts[0]).split(/^##\s+Install\b|^[-*] \*\*\[/mi)[0];
    const items=local.split(/\r?\n/).filter(s=>/^[-*] /.test(s)).slice(0,8);
    if (!items.length) return '';
    return '<ul>'+items.map(s=>'<li>'+h(s.slice(2,460).replace(/\*\*|`/g,'').replace(/\[([^\]]+)\]\([^)]+\)/g,'$1'))+'</li>').join('')+'</ul>';
  }
  function problem() {
    const messages={
      check:lang('Could not check GitHub Releases. Check your connection and try again.','无法检查 GitHub 发布版本，请检查网络后重试。'),
      network:lang('Download interrupted. Check your connection and try again.','下载中断，请检查网络后重试。'),
      verify:lang('Package verification failed. Download the update again.','更新包校验失败，请重新下载。'),
      location:platform==='macos'?lang('Move BranchTrace to Applications and check write access. For Homebrew installs, use brew upgrade.','请将应用拖至「应用程序」并确认有写入权限。通过 Homebrew 安装的用户请使用 brew upgrade。'):
        lang('Extract the entire app to a writable folder, then reopen it.','请将应用完整解压到可写目录后重新打开。'),
      busy:lang('Wait for the current Git operation to finish before updating.','请等待当前 Git 操作完成后再更新。'),
      install:lang('Could not replace or restart the app. Download the installer from GitHub.','无法替换或重启应用，请从 GitHub 下载完整安装包。')
    };
    return messages[reason]||messages.install;
  }
  function progress() {
    const pct=Math.min(100,Math.floor(received*100/release.size));
    panel.querySelector('progress').value=pct;
    panel.querySelector('output').textContent=size(received)+' / '+size(release.size)+'  ·  '+pct+'%';
  }
  function render() {
    const checking=phase==='checking', current=phase==='current', failed=phase==='failed';
    const titles={
      checking:lang('Checking for updates…','正在检查更新…'), current:lang('You’re up to date','已是最新版本'),
      available:lang('Update available','发现新版本'), downloading:lang('Downloading update','正在下载更新'),
      verifying:lang('Verifying package','正在校验更新包'), installing:lang('Installing and restarting…','正在安装并重启…'),
      cancelled:lang('Download cancelled','下载已取消'), failed:lang('Update incomplete','更新未完成')
    };
    const iconName=failed?'warn':current?'check':checking?'refresh':'up';
    const target=release && !current && !checking;
    const now='v'+h(S.version);
    const version=target?now+' → v'+h(release.version):now;
    const details=(target?' · '+size(release.size):'')+
      (release?.date && (target||release.version===S.version)?' · '+h(release.date):'');
    const info=failed?`<p class="update-error">${problem()}</p>`:
      phase==='downloading'?'<progress max="100" value="0"></progress><output></output>':
      phase==='verifying'?'<p>'+lang('Checking SHA-256 and the application files…','正在核对 SHA-256 和应用文件…')+'</p>':
      checking||active()?'':`<div class="update-notes">${notes(current&&release?.version!==S.version?'':release?.notes)}</div>`;
    let actions='';
    if (active()) {
      if (phase!=='installing') actions=button('cancel',cancelling?lang('Cancelling…','正在取消…'):lang('Cancel update','取消更新'),'quiet');
    } else {
      if (!checking) actions=button('page',lang('GitHub release ↗','发布页 ↗'),'quiet');
      actions+='<span class="spacer"></span>';
      if (!current) actions+=button('close',target&&!failed?lang('Later','稍后'):tr('关闭'));
      if (failed) actions+=button('check',lang('Try again','重新检查'),'primary');
      else if (current) actions+=button('close',lang('Done','完成'),'primary');
      else if (target) actions+=button('install',lang('Download and restart','下载更新并重启'),'primary');
    }
    panel.innerHTML=`<div class="update-heading">
      <span class="update-icon ${failed?'warning':''}">${icon(iconName,25)}</span>
      <div><h2 id="update-title" aria-live="polite">${titles[phase]}</h2>
      <div>BranchTrace ${version}${details}</div></div></div>
      ${info}
      ${target&&!active()&&!failed?`<p class="update-hint">${lang('The app will restart after verification. Current variable watches will be cleared.','校验成功后将重启应用，当前变量追踪列表会清空。')}</p>`:''}
      <div class="update-actions">${actions}</div>`;
    if (phase==='downloading') progress();
    if (cancelling && panel.querySelector('[data-update=cancel]')) panel.querySelector('[data-update=cancel]').disabled=true;
  }
  function receive(event) {
    if (event.phase==='available'||event.phase==='current') release=event;
    if (event.phase==='downloading' && !active()) return;
    if (event.received!=null) received=event.received;
    if (phase==='downloading' && event.phase===phase) return progress();
    phase=event.phase;
    reason=event.reason;
    if (!active()) cancelling=false;
    if (panel.open) render();
    else if (phase==='available') {
      notice.innerHTML=button('show',icon('up')+lang('Update to','更新至')+' v'+h(release.version))+button('later',lang('Later','稍后'));
      notice.hidden=false;
    }
  }
  function check() {
    if (phase==='checking'||active()) return;
    phase='checking';
    release=null;
    notice.hidden=true;
    if (panel.open) render();
    send('updates');
  }
  function open() {
    if (panel.open) return;
    notice.hidden=true;
    if (!['checking','available','cancelled'].includes(phase)) check();
    render();
    panel.showModal();
  }
  function click(e) {
    const act=e.target.closest('[data-update]')?.dataset.update;
    if (act==='show') open();
    if (act==='later') notice.hidden=true;
    if (act==='close'&&!active()) panel.close();
    if (act==='page') send('releasePage');
    if (act==='check') check();
    if (act==='install'&&release&&['available','cancelled'].includes(phase)) {
      received=0;
      phase='downloading';
      render();
      send('installUpdate',{version:release.version});
    }
    if (act==='cancel'&&!cancelling) {
      cancelling=true;
      render();
      send('cancelUpdate');
    }
  }
  panel.addEventListener('cancel',e=>{if(active())e.preventDefault()});
  panel.onclick=notice.onclick=click;
  return {check,open,receive};
})();
