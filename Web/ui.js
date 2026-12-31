'use strict';
const $ = selector => document.querySelector(selector);
const escapeText = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
const h = escapeText;
const leaf = path => path.split('/').pop();
const dir = path => path.slice(0, path.lastIndexOf('/') + 1);
const icons = {
  sparkle:'M10 3c0 6-2 8-8 8 6 0 8 2 8 9 0-7 2-9 8-9-6 0-8-2-8-8ZM19 2v6m-3-3h6m-3 11v5m-2.5-2.5h5',
  settings:'M10 2h4l.6 2.1 1.9.8 2-1.1 2.7 2.7-1.1 2 .8 1.9L23 11v2l-2.1.6-.8 1.9 1.1 2-2.7 2.7-2-1.1-1.9.8L14 22h-4l-.6-2.1-1.9-.8-2 1.1-2.7-2.7 1.1-2-.8-1.9L1 13v-2l2.1-.6.8-1.9-1.1-2 2.7-2.7 2 1.1 1.9-.8zM15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0',
  font:'M3 6V4h14v2M10 4v16M6 20h8M15 12v-2h7v2M18.5 10v10M16 20h5',
  up:'M12 16V3m-6 6 6-6 6 6M4 15v5h16v-5',
  crown:'M3 6l5 4 4-7 4 7 5-4-2 11H5zM6 20h12',
  swap:'M3 8h17l-4-4M21 16H4l4 4',
  send:'M12 20V4m-7 7 7-7 7 7',
  globe:'M22 12A10 10 0 1 1 2 12a10 10 0 1 1 20 0M2 12h20M12 2c6 5 6 15 0 20M12 2c-6 5-6 15 0 20',
  expand:'M4 10V4h6m4 0h6v6m0 4v6h-6m-4 0H4v-6M4 4l6 6m4 4 6 6',
  shrink:'M9 3v6H3m12-6v6h6m-6 12v-6h6M3 15h6v6M4 4l5 5m6 6 5 5',
  folder: 'M3 7V5a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v1M3 9h18l-2 10a2 2 0 0 1-2 1H5a2 2 0 0 1-2-2V9Z',
  branch:'M6 4v11M6 17c0-8 12-3 12-10 M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6M18 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6',
  help:'M22 12A10 10 0 1 1 2 12a10 10 0 1 1 20 0M9 9a3 3 0 1 1 4 2.8c-1 .4-1 1.4-1 2.2M12 17v.2',
  lock:'M5 10h14v11H5zM8 10V7a4 4 0 1 1 8 0v3M12 14v3',
  refresh:'M3 11a9 9 0 0 1 15-6l2.5 3M21 3v5h-5M21 13a9 9 0 0 1-15 6l-2.5-3M3 21v-5h5',
  left:'M20 12H4m6-6-6 6 6 6', right:'M4 12h16m-6-6 6 6-6 6',down:'m6 9 6 6 6-6',next:'m9 6 6 6-6 6',
  search:'M18 10.5A7.5 7.5 0 1 1 3 10.5a7.5 7.5 0 1 1 15 0ZM16 16l5 5',
  file:'M5 3h9l5 5v13H5zM14 3v6h5M9 13h6M9 17h4',
  code:'m7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16',
  route:'M3 12h17m-5-5 5 5-5 5M4 5V3h16v2M4 19v2h16v-2',
  graph:'M9 3h6v5H9zM2 16h6v5H2zM16 16h6v5h-6zM5 16v-4h14v4M12 8v4',
  fit:'M3 9V4h5M16 4h5v5M21 15v5h-5M8 20H3v-5M9 9h6v6H9z',
  plus:'M5 12h14M12 5v14',minus:'M5 12h14',close:'M6 6l12 12M6 18 18 6',
  copy:'M8 8h12v13H8zM4 16H3V3h12v1',
  plug:'M8 3v5m8-5v5M5 8h14v3a7 7 0 0 1-14 0zM12 18v4',
  check:'m4 12 5 5L20 6', wrap:'M3 6h17M3 11h14a4 4 0 0 1 0 8h-4m3-3-3 3 3 3M3 17h5',
  warn:'M12 3 2 21h20zM12 9v5m0 3v.2', clock:'M22 12A10 10 0 1 1 2 12a10 10 0 1 1 20 0ZM12 6v6l4 2',
  box:'m12 2 9 5v10l-9 5-9-5V7zM3 7l9 5 9-5M12 12v10M7.5 4.5l9 5',
  panel:'M3 4h18v16H3zM10 4v16M6 9v.1M6 13v.1',
  layers:'m12 3 10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5',
  edit:'M4 16 16 4a2.8 2.8 0 0 1 4 4L8 20l-5 1zM14 6l4 4',
  commit:'M1 12h6m10 0h6M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0',
  filter:'M3 7h5m5 0h8M3 17h10m5 0h3M13 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0M18 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0',
  sort:'M12 4v16m-6-6 6 6 6-6', origin:'M3 4v6q0 4 4 4h13m-6-6 6 6-6 6',
  home:'M3 10l9-8 9 8v11h-7v-7h-4v7H3z'
};
function icon(key, size = 16) {
  return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[key]}"/></svg>`;
}
const actionButton = (act, glyph, title, cls = '') => `<button class="square ${cls}" data-act="${act}" title="${h(title)}" aria-label="${h(title)}">${icon(glyph)}</button>`;
const stats = (obj,compact=false) => `<span class="stats"><b${compact&&!obj.additions?' hidden':''}>+${obj.additions || 0}</b><b${compact&&!obj.deletions?' hidden':''}>−${obj.deletions || 0}</b></span>`;
const glyph = n => n.kind === 'constant' ? 'lock' : n.kind === 'route' ? 'route' : n.kind === 'file' ? 'file' : n.kind === 'controller' ? 'box' : 'code';
const methodTitle = n => n.kind === 'constant' ? n.constants?.[0]?.name || n.name :
  n.kind === 'route' ? n.route : n.kind === 'file' ? leaf(n.path) : n.name + '()';
const nodeTitle = n => n.route || methodTitle(n);
function routeLabel(n) {
  const route = n.route || n.name;
  const split = route.indexOf(' ');
  return split < 1 ? h(route) : `<span class="verb ${route.startsWith('GET ') ? 'get' : ''}">${h(route.slice(0,split))}</span><span class="clip">${h(route.slice(split+1))}</span>`;
}
function dialog(title, body) {
  $('#modal').innerHTML = `<div class="modalhead"><h2>${h(title)}</h2>${actionButton('close','close',tr('关闭'))}</div><div class="modalbody">${body}</div>`;
  $('#modal').showModal();
}
let toastTimer;
function toast(message) {
  clearTimeout(toastTimer);
  $('#toast').textContent = message;
  $('#toast').hidden = false;
  toastTimer = setTimeout(() => $('#toast').hidden = true, 1900);
}
