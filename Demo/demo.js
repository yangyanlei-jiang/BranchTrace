'use strict';

// Loaded after Web/app.js. The desktop app keeps its own host and toolbar.
function startDemo({graph, ids, route, plugins}) {
  const repo = 'https://github.com/yangyanlei-jiang/BranchTrace';
  const desk = $('#desk');
  const compact = matchMedia('(max-width: 959px)');
  const url = new URL(location.href);
  const requested = url.searchParams.get('lang') || navigator.language;
  language = /^zh/i.test(requested) ? 'zh' : 'en';
  S.plugins = plugins;
  const example = exampleSnapshot();

  const header = document.createElement('header');
  header.id = 'demo-bar';
  const tour = document.createElement('section');
  tour.id = 'tour';
  const tabs = document.createElement('nav');
  tabs.id = 'panels';
  desk.prepend(header, tour);
  desk.append(tabs);
  const download = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/></svg>';

  function labels() {
    document.title = lang('BranchTrace · Interactive demo', 'BranchTrace · 在线体验');
    const reset = lang('Reset demo', '重置示例');
    header.innerHTML = `
      <a class="brand" href="${repo}">BranchTrace</a>
      <span class="demo-tag">${lang('Demo','示例')}</span>
      <span class="rule"></span>
      <div class="branch-info">${icon('branch')}<b>${h(example.branch)}</b>${icon('right',14)}${h(example.base)}</div>
      <span class="spacer"></span>
      <button data-reset class="square" title="${reset}" aria-label="${reset}">${icon('refresh',17)}</button>
      ${languageButton()}
      <a class="github" href="${repo}">GitHub ${icon('next',13)}</a>
      <a class="primary" href="${repo}/releases/latest">${download}${lang('Download','下载桌面版')}</a>`;
    const steps = lang(['Order','Discount','Stock'], ['创建订单','计算优惠','预留库存']);
    tour.setAttribute('aria-label', lang('Order review','下单流程审查'));
    tour.innerHTML = `<div class="steps">${steps.map((name,i) =>
      `<button data-step="${i}"><span>${i+1}</span>${name}</button>`).join(icon('next',14))}</div>
      <p aria-live="polite"></p>`;
    tabs.setAttribute('aria-label', lang('Views','视图'));
    tabs.innerHTML = [
      ['browse','folder',lang('Browse','入口与文件')], ['graph','branch',tr('调用链路')],
      ['code','code',lang('Code','代码详情')]
    ].map(([panel,glyph,title]) => `<button data-panel="${panel}">${icon(glyph)}${title}</button>`).join('');
    panel(desk.dataset.view || 'graph');
    updateStep();
  }

  function updateStep() {
    const i = ids.indexOf(S.selected);
    tour.querySelectorAll('button').forEach((button,index) => {
      button.setAttribute('aria-pressed', String(index === i));
    });
    const hints = lang([
      'The order now applies a coupon and reserves stock. Select a method to inspect its diff.',
      'A valid coupon can now discount at most the order subtotal.',
      'The stock query now locks the row before reserving items.'
    ],[
      '下单时新增了优惠计算和库存预留。点击方法，查看对应改动。',
      '优惠券通过有效性检查后，最多可抵扣订单小计。',
      '预留库存前，查询会先锁定对应的库存记录。'
    ]);
    tour.querySelector('p').textContent = hints[i] ||
      lang('Choose a step to return to the order review.', '选择任一步，回到下单流程。');
  }

  function panel(name) {
    desk.dataset.view = name;
    tabs.querySelectorAll('button').forEach(b => {
      b.setAttribute('aria-pressed', String(b.dataset.panel === name));
    });
    if (name === 'graph' && S.active && camera.auto) fitGraph();
  }

  function reset() {
    hideInspector();
    S.data = null;
    S.wrap = true;
    document.documentElement.style.removeProperty('--detail');
    panel('graph');
    display({data:example, demo:true, exampleNode:'create'}, graph);
  }

  // Web/app.js updates the selection from search, file pickers and watch steps too.
  new MutationObserver(updateStep).observe($('#detail'), {childList:true});
  document.addEventListener('click', e => {
    const button = e.target.closest('button,#scene .node');
    if (!button) return;
    const {act, step, panel:target} = button.dataset;
    if (button.hasAttribute('data-reset')) return reset();
    if (target) return panel(target);
    if (step !== undefined) {
      hideInspector();
      S.mode = 'entries';
      $('#search').value = '';
      chooseEntry(route, ids[Number(step)]);
      panel('code');
    } else if (act === 'language') {
      url.searchParams.set('lang',language);
      history.replaceState(null, '', url);
      labels();
    } else if (act === 'entry') {
      panel('graph');
    } else if (['node','file','caller','step'].includes(act)) {
      // Leave the graph unobstructed. Tracking remains available in the code pane.
      hideInspector();
      panel('code');
    }
  });

  // The desktop copy action uses a native clipboard bridge.
  document.addEventListener('click', async e => {
    if (!e.target.closest('[data-act="copy"]')) return;
    e.stopImmediatePropagation();
    const node = S.index.get(S.selected);
    const path = node.path + (S.tab === 'file' ? '' : ':' + node.line);
    try {
      await navigator.clipboard.writeText(path);
      toast(tr('已复制路径'));
    } catch {
      dialog(lang('Copy path','复制路径'), `<p>${h(path)}</p>`);
    }
  }, true);
  document.addEventListener('dragover', e => e.preventDefault());
  document.addEventListener('drop', e => {
    e.preventDefault();
    toast(lang('This demo uses sample files only. Open local projects in the desktop app.',
               '在线体验仅使用示例文件。请在桌面版中打开本地项目。'));
  });
  compact.addEventListener('change', () => {
    if (S.full) setFull(false, false);
    panel('graph');
  });
  localize();
  labels();
  reset();
}
