'use strict';

// Loaded after Web/app.js. The desktop app keeps its own host and toolbar.
function startDemo({graph, ids, route, plugins, version}) {
  const repo = 'https://github.com/yangyanlei-jiang/BranchTrace';
  const desk = $('#desk');
  const compact = matchMedia('(max-width: 959px)');
  const url = new URL(location.href);
  const requested = url.searchParams.get('lang') || 'en';
  const stepNames = ['order', 'discount', 'stock'];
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

  // Prewritten for the bundled diff. The browser never calls a model.
  const notes = new Map([
    ['$off = CouponService::discount(', 'Apply the cart’s coupon.', '结算前先计算优惠金额。'],
    ['StockService::reserve($cart);', 'Hold the items before checkout.', '结算前先预留库存。'],
    ['$net = $sum - $off;', 'Subtract the discount.', '从订单小计中减去优惠金额。'],
    ['return $cart->checkout($net);', 'Check out at the new total.', '按优惠后的金额结算。'],
    ['if (!$coupon?->isValid()) {', 'A missing or invalid coupon gives no discount.', '没有优惠券或券已失效时，不抵扣。'],
    ['return min($sum, $value);', 'Cap the discount so the total cannot go below zero.', '抵扣额不超过小计，避免应付金额为负。'],
    ['->lockForUpdate()', 'Lock the stock row so concurrent orders wait their turn.', '锁定这条库存记录，其他订单需等待锁释放。'],
    ['->findOrFail($id);', 'Stop if the stock record is missing.', '找不到库存记录时中止操作。'],
    ['return $order->load([', 'Include items and the coupon in the order details.', '订单详情中一并返回商品和优惠券。'],
    ['const coupon = code.trim() || null', 'Treat a blank code as no coupon.', '把空白优惠码当作未填。'],
    ["return postJSON('/api/orders', {", 'Send the coupon with the order.', '下单时带上优惠码。'],
    ["'Accept': 'application/json',", 'Request a JSON response.', '要求接口返回 JSON。'],
    ['if (!response.ok) {', 'Report HTTP errors before parsing the response.', '解析响应前先检查 HTTP 请求是否成功。'],
    ["'reservation_minutes' => 15,", 'Hold stock for five more minutes.', '库存预留时间延长 5 分钟。']
  ].map(([code,en,zh]) => [code, {en,zh}]));
  let showNotes = true;

  function renderNotes() {
    const area = $('#detail .codearea');
    if (!area) return;
    const matches = [];
    for (const row of area.querySelectorAll('.code-row.add')) {
      const note = notes.get(row.querySelector('code').textContent.trim());
      if (note) matches.push([row, note[language]]);
    }
    if (!matches.length) return;
    let button = $('#detail [data-notes]');
    if (!button) {
      button = document.createElement('button');
      button.dataset.notes = '';
      button.className = 'ai-trigger';
      button.title = lang('Toggle prewritten notes. This demo makes no AI requests.',
                          '显示或隐藏预写的示例解读。在线演示不会调用 AI。');
      button.innerHTML = icon('sparkle',14) + lang('Codex sample notes','Codex 示例解读');
      button.onclick = () => { showNotes = !showNotes; renderNotes(); };
      $('#detail .detail-title .spacer').after(button);
    }
    button.setAttribute('aria-pressed', String(showNotes));
    area.classList.toggle('with-notes',showNotes);
    area.querySelectorAll('.ai-inline').forEach(cell => cell.remove());
    if (!showNotes) return;
    for (const [row,text] of matches) {
      const cell = document.createElement('span');
      cell.className = 'ai-inline';
      cell.textContent = text;
      row.append(cell);
    }
  }

  function labels() {
    document.title = lang('BranchTrace · Review Git changes along the call graph', 'BranchTrace · 沿调用链审查 Git 变更');
    const reset = lang('Reset demo', '重置示例');
    header.innerHTML = `
      <a class="brand" href="${repo}">BranchTrace</a>
      <span class="demo-tag">v${version} · ${lang('Demo','示例')}</span>
      <span class="rule"></span>
      <div class="branch-info">${icon('branch')}<b>${h(example.branch)}</b>${icon('right',14)}${h(example.base)}</div>
      <span class="spacer"></span>
      <button data-reset class="square" title="${reset}" aria-label="${reset}">${icon('refresh',17)}</button>
      ${languageButton()}
      <a class="github" href="${repo}">GitHub ${icon('next',13)}</a>
      <a class="primary" href="${repo}/releases/latest">${download}${lang('Download','下载桌面版')}<span class="platforms">macOS / Windows</span></a>`;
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
    if (i > 0 || (i === 0 && desk.dataset.view === 'code')) url.searchParams.set('step',stepNames[i]);
    else url.searchParams.delete('step');
    if (url.href !== location.href) history.replaceState(null, '', url);
    tour.querySelectorAll('button').forEach((button,index) => {
      button.setAttribute('aria-pressed', String(index === i));
    });
    const hints = lang([
      'Why does a coupon change affect stock? Follow the calls from create().',
      'What if the coupon is worth more than the order? Check the return value.',
      'The stock query now locks the row before reserving items.'
    ],[
      '加优惠券为什么要改库存？沿着 create() 的两条调用往下看。',
      '优惠券面额比订单金额还高时，会抵扣多少？看最后的返回值。',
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
    showNotes = true;
    document.documentElement.style.removeProperty('--detail');
    panel('graph');
    display({data:example, demo:true, exampleNode:'create'}, graph);
  }

  // Web/app.js updates the selection from search, file pickers and watch steps too.
  new MutationObserver(() => { updateStep(); renderNotes(); }).observe($('#detail'), {childList:true});
  document.addEventListener('click', e => {
    const button = e.target.closest('button,#scene .node');
    if (!button) return;
    const {act, step, panel:target} = button.dataset;
    if (button.hasAttribute('data-reset')) return reset();
    if (target) return panel(target);
    if (step !== undefined) {
      hideInspector();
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
  const step = stepNames.indexOf(url.searchParams.get('step'));
  localize();
  labels();
  reset();
  if (step >= 0) tour.querySelectorAll('[data-step]')[step].click();
}
