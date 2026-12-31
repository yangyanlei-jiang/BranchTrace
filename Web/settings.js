'use strict';

// The native hosts store only these small, per-user display and startup options.
// Language, IDE choice and project history retain their original host settings.
const Settings = (() => {
  const range = (from, to) => Array.from({length:to-from+1}, (_,i)=>String(from+i));
  const choices = {
    theme:['classic','macos'], font:['auto'], size:['auto', ...range(9,24)], spacing:['150','130','175','200'],
    listSize:['12','11','13','14','15','16'], tabs:['4','2','8']
  };
  const colors = {addText:'#006143',addBg:'#e6f9f0',delText:'#ac301c',delBg:'#ffefeb'};
  const defaults = {...colors, numbers:'on', wrap:'on', syntax:'on', reopen:'on', updates:'on', moveReply:'on'};
  for (const [key, values] of Object.entries(choices)) defaults[key]=values[0];
  let prefs = {...defaults}, section='general', model='', apiModel='';
  const density = matchMedia('(min-resolution: 2dppx)');
  const title = () => lang('Settings','设置');
  const button = () => actionButton('settings','settings',title()+'  '+shortcut('⌘,'));
  const fontSize = () => prefs.size==='auto' ? (density.matches ? 10 : 11) : Number(prefs.size);
  const lineHeight = () => Math.floor(fontSize()*Number(prefs.spacing)/100);

  function load(saved={}) {
    // Compare two different fallback faces so missing fonts don't appear in the menu.
    const ctx=document.createElement('canvas').getContext('2d');
    const width=face=>{
      ctx.font='32px '+face;
      return ctx.measureText('Wi0m1{}[]').width;
    };
    const fonts=['Menlo','Monaco','SF Mono','Consolas','Cascadia Code','Cascadia Mono',
      'JetBrains Mono','Fira Code','Source Code Pro','IBM Plex Mono','Courier New','Lucida Console'];
    choices.font=['auto', ...fonts.filter(name=>ctx && width('"'+name+'",serif')===width('"'+name+'",sans-serif'))];
    prefs={...defaults};
    for (const key of Object.keys(defaults)) {
      const value=saved?.[key];
      if (typeof value!=='string') continue;
      if (key in colors ? /^#[0-9a-f]{6}$/i.test(value) : (choices[key] || ['on','off']).includes(value))
        prefs[key]=value;
    }
    const validModel=value=>typeof value==='string' && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/.test(value)?value:'';
    model=validModel(saved?.codexModel);
    apiModel=validModel(saved?.apiModel);
    DeskGit.restoreOrder(saved?.paneOrder);
    apply();
  }

  function apply() {
    const root=document.documentElement, style=root.style;
    root.dataset.theme=prefs.theme;
    style.setProperty('--code-font',prefs.font==='auto'?'var(--mono)':'"'+prefs.font+'",var(--mono)');
    style.setProperty('--code-size',fontSize()+'px');
    style.setProperty('--code-line',lineHeight()+'px');
    style.setProperty('--list-size',prefs.listSize+'px');
    style.setProperty('--tab-width',prefs.tabs);
    for (const key of Object.keys(colors)) style.setProperty('--'+key,prefs[key]);
    root.classList.toggle('no-numbers',prefs.numbers==='off');
    root.classList.toggle('plain-code',prefs.syntax==='off');
    CodexAI.setMovable(prefs.moveReply==='on');
    S.wrap=prefs.wrap==='on';
    $('#detail .codearea')?.classList.toggle('wrapped',S.wrap);
    $('#detail [data-act="wrap"]')?.classList.toggle('on',S.wrap);
    const preview=$('#settings-preview');
    if (preview) {
      preview.classList.toggle('wrapped',S.wrap);
      $('#font-metrics').textContent=fontSize()+' px / '+lineHeight()+' px';
    }
  }
  function save() {
    apply();
    send('preferences',{value:{...prefs,codexModel:model,apiModel,paneOrder:DeskGit.paneOrder()}});
  }
  function toggleWrap() {
    prefs.wrap=S.wrap?'off':'on';
    save();
  }
  density.addEventListener('change',()=>{ if (prefs.size==='auto') apply(); });

  function select(key,label,items,unit='') {
    const value=key==='language'?language:prefs[key];
    return `<label class="pref-row">${label}<select name="${key}">${items.map(item=>{
      const [id,text]=Array.isArray(item)?item:[item,item+unit];
      return `<option value="${h(id)}" ${id===value?'selected':''}>${h(text)}</option>`;
    }).join('')}</select></label>`;
  }
  function check(key,label) {
    return `<label class="pref-check"><input type="checkbox" name="${key}" ${prefs[key]==='on'?'checked':''}>${label}</label>`;
  }
  function swatch(key,label) {
    return `<label class="pref-color">${label}<input type="color" name="${key}" value="${prefs[key]}"></label>`;
  }
  function sample() {
    return `<div class="pref-caption">${lang('Preview','预览')}<span id="font-metrics"></span></div>
      <div id="settings-preview">
        ${row(9,' ','function total(items) {','',9,9)}
        ${row(10,'−','\treturn items.length;','del',10,10)}
        ${row(10,'+','\treturn items.reduce((sum, item) => sum + item.price, 0);','add',10,'')}
        ${row(11,' ','}','',11,11)}
      </div>`;
  }
  function general() {
    return select('language',lang('Language','界面语言'),[['en','English'],['zh','简体中文']])+
      check('reopen',lang('Reopen the last repository at launch','启动时打开最近使用的仓库'))+
      check('updates',lang('Check for updates at launch','启动时自动检查更新'))+
      `<div class="pref-tool"><div><strong>BranchTrace</strong><small>v${h(S.version)}</small></div>
        <button data-act="updates">${tr('检查更新')}</button></div>`;
  }
  function appearance() {
    const names={classic:lang('Classic','经典'), macos:'macOS'};
    return `<fieldset class="theme-picker">
      <legend>${lang('Interface theme','界面主题')}</legend>
      ${choices.theme.map(theme=>`<label>
        <input type="radio" name="theme" value="${theme}" ${prefs.theme===theme?'checked':''}>
        <span aria-hidden="true" class="theme-art ${theme}">
          <span class="mini-bar"><i></i><i></i><i></i></span>
          <span class="mini-list"><i></i><i></i><i></i><i></i></span>
          <span class="mini-graph"><i></i><i></i></span>
          <span class="mini-diff"><i></i><i></i></span>
        </span>
        <span class="theme-name">${names[theme]}</span>
      </label>`).join('')}
    </fieldset>
    <p class="theme-note">${lang('Applies to all projects on this device. Fonts and diff colors stay the same.',
      '主题适用于本机所有项目。切换主题会保留字体和差异配色。')}</p>`;
  }
  function fonts() {
    const auto=lang('Automatic','自动');
    const face=choices.font.find(name=>['Menlo','Consolas','SF Mono'].includes(name)) || 'monospace';
    return select('font',lang('Code font','代码字体'),[['auto',auto+' · '+face],...choices.font.slice(1)])+
      select('size',lang('Font size','代码字号'),[['auto',auto],...choices.size.slice(1)],' px')+
      select('spacing',lang('Line height','行高'),choices.spacing,'%')+
      select('listSize',lang('Entry and file list size','入口与文件列表字号'),choices.listSize,' px')+sample();
  }
  function diff() {
    const text=lang('Text','文字'), bg=lang('Background','背景');
    return `<div class="pref-checks">${check('wrap',tr('自动换行'))}${check('numbers',lang('Line numbers','显示行号'))}
        ${check('syntax',lang('Syntax highlighting','语法高亮'))}</div>
      ${select('tabs',lang('Tab width','制表符宽度'),choices.tabs,lang(' spaces',' 个空格'))}
      <div class="pref-row"><span>${lang('Added lines','新增行')}</span>${swatch('addText',text)}${swatch('addBg',bg)}</div>
      <div class="pref-row"><span>${lang('Deleted lines','删除行')}</span>${swatch('delText',text)}${swatch('delBg',bg)}</div>${sample()}`;
  }
  function tools() {
    return `<div class="pref-tool"><div><strong>${lang('Code editor','代码编辑器')}</strong>
        <small>${lang('Right-click a line in the diff or source and choose Open in IDE.','右键点击差异或源码，选择「在 IDE 中打开」定位到该行。')}</small></div>
        <button data-act="editorSettings">${lang('Choose IDE…','选择 IDE…')}</button></div>
      <div class="pref-tool"><div><strong>${tr('语言插件')}</strong>
        <small>${S.plugins.map(p=>h(p.name)).join(' · ')}</small></div>
        <button data-act="plugins">${lang('View plugins','查看插件')}</button></div>`;
  }
  function draw() {
    const sections=[
      ['general','filter',lang('General','通用'),general],
      ['appearance','panel',lang('Appearance','外观'),appearance],
      ['fonts','font',lang('Fonts','字体'),fonts],
      ['diff','layers',lang('Diff','差异'),diff],
      ['tools','plug',lang('Tools','工具'),tools],
      ['subscription','sparkle',lang('Subscription','订阅'),CodexAI.settings]
    ];
    const current=sections.find(([key])=>key===section);
    const panel=$('#settings');
    panel.innerHTML=`<nav aria-label="${title()}">${sections.map(([key,glyph,label])=>
      `<button data-pane="${key}" aria-pressed="${key===section}">${icon(glyph,20)}${label}</button>`).join('')}</nav>
      <section aria-label="${current[2]}">${current[3]()}</section>
      <footer>${['fonts','diff'].includes(section)?`<button data-reset-pane>${lang('Restore page defaults','恢复本页默认值')}</button>`:''}
        <span class="spacer"></span><button class="primary" data-act="close">${lang('Done','完成')}</button></footer>`;
    apply();
  }
  function open(pane) {
    if (pane==='subscription') section=pane;
    closeFileMenu();
    dialog(title(),'<div id="settings"></div>');
    const panel=$('#settings');
    // A close event from an earlier dialog may still be queued.
    const modal=$('#modal');
    function cleanup() {
      if (modal.open && panel.isConnected) return;
      modal.removeEventListener('close',cleanup);
      panel.remove();
    }
    modal.addEventListener('close',cleanup);
    panel.onclick=e=>{
      const tab=e.target.closest('[data-pane]');
      if (tab) {
        section=tab.dataset.pane;
        draw();
        panel.querySelector('[aria-pressed=true]').focus();
      } else if (e.target.closest('[data-reset-pane]')) {
        for (const input of panel.querySelectorAll('[name]')) prefs[input.name]=defaults[input.name];
        save();
        draw();
      }
    };
    panel.oninput=e=>{
      const field=e.target;
      if (field.type==='color') {
        prefs[field.name]=field.value;
        apply();
      }
    };
    panel.onchange=e=>{
      const field=e.target;
      if (field.name==='language') {
        language=field.value;
        send('language',{value:language});
        localize();
        $('#modal h2').textContent=title();
        $('#modal [data-act=close]').outerHTML=actionButton('close','close',tr('关闭'));
        draw();
        panel.querySelector('[name=language]').focus();
      } else if (Object.hasOwn(defaults,field.name)) {
        prefs[field.name]=field.type==='checkbox'?(field.checked?'on':'off'):field.value;
        save();
      }
    };
    draw();
    panel.querySelector('[aria-pressed=true]').focus();
  }
  return {button,load,open,toggleWrap,save,check,get model(){return model},get apiModel(){return apiModel},
    setModel(value,api){if(api) apiModel=value; else model=value; save()}};
})();
