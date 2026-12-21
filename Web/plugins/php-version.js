// Optional PHP convention resolver. These are possible runtime destinations,
// not ordinary calls. The graph keeps only paths that reach a changed symbol.
globalThis.branchTracePHPVersion = function (files, link, lexPHP) {
  'use strict';

  const lower = text => (text || '').toLowerCase();
  const owner = node => lower(node.qualifiedOwner || node.owner);
  const versions = new Map(), services = new Map(), parents = new Map(), methods = new Map();
  const actions = [];

  // Match an init(__METHOD__) result only when that same value is bootstrapped.
  // A wrapper may instead forward its first parameter; resolve it on the actual
  // controller's class chain below. Reassignments invalidate local bindings.
  function inspect(tokens, node, index) {
    const at = i => tokens[i]?.v;
    const endArgs = tokens[index + 1]?.mate;
    if (!(endArgs > index)) return;
    const param = tokens.slice(index + 2, Math.min(endArgs, index + 18)).find(t => t.v.startsWith('$'))?.v;
    let body = endArgs + 1;
    while (body - endArgs < 36 && at(body) && at(body) !== '{') body++;
    const end = tokens[body]?.mate;
    if (!(end > body) || tokens[end].line !== node.endLine) return;
    const locals = new Map(), calls = [], evidence = new Set();
    let wrapper;
    function bootstrap(binding, line) {
      if (binding.direct) calls.push({ line, type: 'version', folder: binding.folder });
      else wrapper = { type: 'version', folder: binding.folder };
    }
    for (let i = body + 1; i < end; i++) {
      const value = at(i), name = lower(value);
      if (tokens[i].literal != null) evidence.add(lower(tokens[i].literal).replace(/\\+/g, '/'));
      if (tokens[i].id) evidence.add(name);
      if (value.startsWith('$') && at(i + 1) === '=') locals.delete(value);
      if (at(i + 1) !== '(' || !['->', '?->', '::'].includes(at(i - 1))) continue;
      const receiver = at(i - 2);
      if (name === 'bootstrap' && locals.has(receiver)) {
        bootstrap(locals.get(receiver), tokens[i].line);
        continue;
      }
      if (!['$this', 'self', 'static', 'parent'].includes(receiver)) continue;
      const direct = lower(at(i + 2)) === '__method__';
      if ((!direct && (!param || at(i + 2) !== param)) || ![',', ')'].includes(at(i + 3))) continue;
      if (name !== 'init') {
        if (direct) calls.push({ line: tokens[i].line, helper: name, parent: receiver === 'parent' });
        continue;
      }
      const close = tokens[i + 1].mate;
      if (close < i || close - i > 128) continue;
      // The optional third argument names a subdirectory. Never guess a
      // directory when its value is dynamic.
      let commas = 0, folder = '';
      for (let j = i + 3; j < close; j++) {
        if (tokens[j].mate > j) { j = tokens[j].mate; continue; }
        if (at(j) === ',' && ++commas === 2 && j + 1 < close && lower(at(j + 1)) !== 'null') {
          const literal = tokens[j + 1].literal;
          folder = literal && /^\w+$/.test(literal) && [',', ')'].includes(at(j + 2)) ? lower(literal) + '/' : null;
        }
      }
      if (folder === null) continue;
      const binding = { direct, folder };
      if (['->', '?->'].includes(at(close + 1)) && lower(at(close + 2)) === 'bootstrap' && at(close + 3) === '(') {
        bootstrap(binding, tokens[close + 2].line);
      } else if (at(i - 3) === '=' && at(i - 4)?.startsWith('$') && at(close + 1) === ';') {
        locals.set(at(i - 4), binding);
      }
    }
    // Reflection-based wrappers transform Http/Controllers/XController into
    // Services/XService. Preserve any nested namespace during that mapping.
    if (param && ['reflectionmethod', 'invoke', 'str_replace', 'http/controllers', 'services', 'controller', 'service']
      .every(key => evidence.has(key))) wrapper = { type: 'service' };
    return { calls, wrapper };
  }

  function matchesClass(node, path) {
    const cls = owner(node).replace(/\\/g, '/');
    if (!cls) return false;
    return cls.includes('/') ? ('/' + cls).endsWith('/' + path) : cls === path.slice(path.lastIndexOf('/') + 1);
  }

  for (const file of files) {
    const path = lower(file.path);
    const version = /^(.*\/|)services\/version\/([\w/]+)\/_v\d+\.php$/.exec(path);
    const service = /^(.*\/|)services\/([\w/]+service)\.php$/.exec(path);
    const controller = /^(.*\/|)controllers\/((?:\w+\/)*)(\w+)controller\.php$/.exec(path);
    if (version || service) {
      const [, root, serviceName] = version || service;
      const target = version ? versions : services;
      const expected = path.slice(root.length, -4);
      for (const node of file.symbols) {
        if (!matchesClass(node, expected)) continue;
        const id = root + serviceName + '#' + lower(node.name);
        if (!target.has(id)) target.set(id, []);
        target.get(id).push(node);
      }
    }
    if (!controller) continue;
    const [, base, folder, name] = controller;
    const root = base.replace(/(^|\/)http\/$/, '$1');
    // Keep identical class names in different packages independent.
    const scope = root + ':';
    for (const cls of file.php?.classes || []) {
      if (cls.parent) parents.set(scope + lower(cls.name), scope + lower(cls.parent));
    }
    const tokens = lexPHP(file.source);
    if (!tokens) continue;
    const declarations = new Map();
    for (let i = 0; i < tokens.length; i++) {
      if (lower(tokens[i].v) !== 'function') continue;
      const index = i + (tokens[i + 1]?.v === '&' ? 2 : 1);
      const name = tokens[index];
      if (name?.id) declarations.set(name.line + '#' + name.v, index);
    }
    for (const node of file.symbols) {
      if (!matchesClass(node, path.slice(base.length, -4))) continue;
      const index = declarations.get(node.line + '#' + node.name);
      if (index === undefined) continue;
      const result = inspect(tokens, node, index);
      if (!result) continue;
      const cls = scope + owner(node);
      methods.set(cls + '#' + lower(node.name), result.wrapper);
      if (result.calls.length) actions.push({ node, cls, root, folder, name, calls: result.calls });
    }
  }

  function inherited(cls, name) {
    for (let i = 0; cls && i < 32; i++, cls = parents.get(cls)) {
      const key = cls + '#' + name;
      if (methods.has(key)) return methods.get(key);
    }
  }

  for (const { node, cls, root, folder, name, calls } of actions) {
    for (const call of calls) {
      const rule = call.helper ? inherited(call.parent ? parents.get(cls) : cls, call.helper) : call;
      if (!rule) continue;
      const versioned = rule.type === 'version';
      const key = versioned ? rule.folder + name : folder + name + 'service';
      const candidates = (versioned ? versions : services).get(root + key + '#' + lower(node.name)) || [];
      for (const to of candidates) link(node, to, 'dispatch', call.line);
    }
  }
};
