// Worker-safe local analysis. Repository text is input data and is never evaluated.
(() => {
  'use strict';

  const byExtension = new Map(), plugins = new Map();
  const contexts = new WeakMap();

  function register(plugin) {
    const { id, name, analyze } = plugin;
    if (!/^[a-z][a-z0-9-]*$/.test(id || '') || !name || typeof analyze !== 'function' ||
        !Array.isArray(plugin.extensions) || !plugin.extensions.length || plugins.has(id)) {
      throw new TypeError('语言插件配置无效或 ID 重复：' + id);
    }
    const extensions = [...new Set(plugin.extensions.map(ext => ext.toLowerCase()))];
    for (const ext of extensions) {
      if (!/^[a-z0-9]+$/.test(ext) || byExtension.has(ext)) {
        throw new TypeError('语言插件扩展名无效或重复：' + ext);
      }
    }
    plugins.set(id, { id, name, extensions });
    for (const ext of extensions) byExtension.set(ext, plugin);
  }

  const control = new Set(('if else for foreach while switch catch do try match return throw typeof ' +
    'function fn class interface new super require import export await yield isset empty unset ' +
    'array list echo print exit die include include_once require_once assert with').split(' '));
  const member = new Set(['.', '?.', '->', '?->', '::']);
  const beforeRegex = new Set(['=', '(', '[', '{', ',', '!', ':', ';', '=>', '?', 'return', 'throw', 'case']);
  const names = value => (value || '').replace(/[$._\s-]/g, '').toLowerCase();
  const baseName = path => path.slice(path.lastIndexOf('/') + 1);
  function stem(path) {
    const dot = path.lastIndexOf('.');
    return dot > path.lastIndexOf('/') ? path.slice(0, dot) : path;
  }
  const unique = (map, key, value) => {
    if (!map.has(key)) map.set(key, value);
    else if (map.get(key) !== value) map.set(key, null);
  };

  // Keep token locations, paired delimiters and literal values for routes/imports.
  // Comments and strings cannot create calls. Bound pathological generated files.
  function lex(source, lang) {
    const tokens = [], stack = [];
    const pattern = /\s+|[a-zA-Z_$\u0080-\uffff][\w$\u0080-\uffff]*|\d+|\?->|->|::|=>|\?\.|./gy;
    const opening = new Map([[')', '('], [']', '['], ['}', '{']]);
    let line = 1, index = 0;
    while (index < source.length) {
      if (tokens.length >= 320000) return null;
      pattern.lastIndex = index;
      const raw = pattern.exec(source)[0];
      let end = pattern.lastIndex, literal, skip = /^\s/.test(raw);
      const next = source[end];
      if ((raw === '/' && next === '/' && lang !== 'python') ||
          (raw === '#' && lang === 'python') ||
          (raw === '#' && lang === 'php' && next !== '[')) {
        end = source.indexOf('\n', end);
        if (end < 0) end = source.length;
        skip = true;
      } else if (raw === '/' && next === '*' && lang !== 'python') {
        end = source.indexOf('*/', end + 1);
        end = end < 0 ? source.length : end + 2;
        skip = true;
      } else if (lang === 'js' && raw === '/' && (!tokens.length || beforeRegex.has(tokens[tokens.length - 1].v))) {
        let inClass = false;
        while (end < source.length && source[end] !== '\n') {
          const ch = source[end++];
          if (ch === '\\' && end < source.length) end++;
          else if (ch === '[') inClass = true;
          else if (ch === ']') inClass = false;
          else if (ch === '/' && !inClass) break;
        }
      } else if (raw === '"' || raw === "'" || raw === '\x60') {
        const multi = lang === 'python' || (lang === 'java' && raw === '"');
        const quote = multi && source.startsWith(raw.repeat(3), index) ? raw.repeat(3) : raw;
        const verbatim = lang === 'go' && raw === '\x60';
        end = index + quote.length;
        while (end < source.length && !source.startsWith(quote, end)) {
          if (!verbatim && source[end] === '\\') end++;
          end++;
        }
        literal = source.slice(index + quote.length, Math.min(end, index + 500));
        end = Math.min(end + quote.length, source.length);
      }
      if (!skip) {
        const i = tokens.length;
        tokens.push({
          v: raw.slice(0, 256), literal, line,
          id: /^[a-zA-Z_$\u0080-\uffff]/.test(raw), mate: -1
        });
        if ('([{'.includes(raw)) stack.push(i);
        else if (stack.length && opening.get(raw) === tokens[stack[stack.length - 1]].v) {
          const start = stack.pop();
          tokens[i].mate = start;
          tokens[start].mate = i;
        }
      }
      const firstLine = line;
      for (; index < end; index++) {
        if (source[index] === '\n') line++;
      }
      if (!skip && line > firstLine) tokens[tokens.length - 1].endLine = line;
    }
    return tokens;
  }

  function moduleFile(project, path, spec) {
    if (!spec || !/^(\.{1,2}\/|@\/|~\/)/.test(spec)) return;
    const parts = spec.startsWith('.') ? path.split('/').slice(0, -1) : ['src'];
    for (const item of spec.split('/')) {
      if (item === '..') parts.pop();
      else if (item && !['.', '@', '~'].includes(item)) parts.push(item);
    }
    const name = parts.join('/');
    return project.paths.get(name) || project.modules.get(name) ||
      project.modules.get(name + '/index') || (/\.[cm]?jsx?$/i.test(name) ? project.modules.get(stem(name)) : undefined);
  }

  function bindImports(project, file, tokens) {
    const at = i => tokens[i]?.v;
    const bind = (start, stop, literal) => {
      const target = moduleFile(project, file.path, literal);
      if (target) file.dependencies.set(target, tokens[start - 1].line);
      for (let i = start; i < stop; i++) {
        if (!tokens[i].id || at(i) === 'type') continue;
        const name = i === start ? 'default' : at(i);
        if (at(i + 1) === 'as' || at(i + 1) === ':') i += 2;
        else if (at(i) === 'as') i++;
        file.imports.set(at(i), { target, name });
      }
    };
    for (let i = 0; i < tokens.length; i++) {
      if (at(i) === 'import' && at(i + 1) !== '(') {
        let j = i + 1;
        while (j < tokens.length && j - i < 256 && !tokens[j].literal && at(j) !== ';') j++;
        if (tokens[j]?.literal) bind(i + 1, j - 1, tokens[j].literal);
      } else if (at(i) === 'require' && at(i - 1) === '=' && tokens[i + 2]?.literal) {
        const start = at(i - 2) === '}' ? tokens[i - 2].mate : i - 2;
        if (start > 0) bind(start, i - 1, tokens[i + 2].literal);
      }
    }
  }

  function routeAt(tokens, i, options, info) {
    const verb = tokens[i].v.toUpperCase();
    if (!/^(GET|HEAD|PATCH|POST|DELETE|PUT|OPTIONS|ANY|ROUTE)$/.test(verb) ||
        !member.has(tokens[i - 1]?.v) || tokens[i + 1]?.v !== '(' || !tokens[i + 2]?.literal ||
        tokens[i + 3]?.v !== ',') return;
    const receiver = tokens[i - 2]?.v || '';
    if (info === null || (!info && !options.router(receiver, tokens[i - 1].v)) || tokens[i - 3]?.v === '@') return;
    const end = tokens[i + 1].mate;
    if (end <= i || end - i > 20000) return;
    const path = info?.path ?? tokens[i + 2].literal;
    const label = (verb === 'ROUTE' ? 'ANY' : verb) + ' ' + path;
    const last = end - (tokens[end - 1].v === ',' ? 2 : 1);
    let handler = options.handler?.(tokens, last, info);
    // The last argument is usually the registered callback. An inline closure
    // doesn't need a synthetic edge: calls within its body belong to this route.
    if (!handler && tokens[last].id) {
      if (member.has(tokens[last - 1]?.v)) {
        handler = { receiver: tokens[last - 2].v, name: tokens[last].v };
      } else if (tokens[last - 1]?.v === ',') {
        handler = { name: tokens[last].v };
      }
    }
    return { label, end, handler };
  }

  function decoratorAt(tokens, i) {
    const label = tokens[i].v.replace(/Mapping$/, '').toUpperCase();
    if (tokens[i + 1]?.v !== '(' || !/^(GET|HEAD|PATCH|POST|DELETE|PUT|OPTIONS|ROUTE|REQUEST)$/.test(label)) return;
    const start = tokens[i - 1]?.v === '@' ? i - 1 :
      tokens[i - 1]?.v === '.' && tokens[i - 3]?.v === '@' ? i - 3 : -1;
    const end = tokens[i + 1].mate;
    if (start < 0 || end <= i) return;
    const args = tokens.slice(i + 2, Math.min(end, i + 36));
    const path = args.find(token => token.literal)?.literal ?? '/';
    const verb = label === 'ROUTE' || label === 'REQUEST'
      ? args.find(token => /^(GET|POST|PUT|DELETE|PATCH)$/i.test(token.literal))?.literal || 'ANY'
      : label;
    return { start, end, label: verb + ' ' + path };
  }

  function arrowEnd(tokens, arrow) {
    const start = arrow + 1;
    if (tokens[start]?.v === '{') return tokens[start].mate;
    let i = start;
    for (let steps = 0; i < tokens.length; i++) {
      if (++steps > 256) return -1;
      const t = tokens[i];
      if (t.v === ',' || t.v === ';' || t.v === '}' ||
          (i > start && t.line > tokens[i - 1].line && t.id)) break;
      if (t.mate > i) i = t.mate;
    }
    return i - 1;
  }

  // Recognize only declarations with a concrete body. Skip signatures, control
  // statements and ordinary call expressions. Ranges use inclusive token indexes.
  function definition(tokens, i, lang) {
    const at = n => tokens[n]?.v;
    let j = i + 1;
    if (lang === 'js' && (at(j) === '=' || at(j) === ':')) {
      if (member.has(at(i - 1)) && at(i - 2) !== 'exports') return;
      j++;
      if (at(j) === 'async') j++;
      const expression = at(j) === 'function';
      if (expression) j++;
      if (at(j) === '(' && tokens[j].mate > j) j = tokens[j].mate + 1;
      else if (tokens[j]?.id) j++;
      else return;
      if (expression && at(j) === '{') return { end: tokens[j].mate };
      if (at(j) === ':') {
        for (let k = 0; k < 20 && ![';', '=', '{', '=>', ','].includes(at(j)); k++) j++;
      }
      if (at(j) === '=>') return { end: arrowEnd(tokens, j) };
      return;
    }
    if (lang === 'js' && at(j) === '<') {
      while (j - i < 30 && at(j) && at(j) !== '>') j++;
      j++;
    }
    if (at(j) !== '(' || tokens[j].mate <= j || member.has(at(i - 1)) || at(i - 1) === '@') return;
    j = tokens[j].mate + 1;
    const named = at(i - 1) === 'function' ||
      (at(i - 2) === 'function' && ['*', '&'].includes(at(i - 1)));
    if (lang === 'php' && !named) return;
    if (at(j) === ':') {
      for (let k = 0; k < 36 && at(j) && !['{', ';', '}', '=', '=>'].includes(at(j)); k++) j++;
    }
    if (at(j) !== '{') return;
    return { end: tokens[j].mate, named };
  }

  function makeNode(file, name, kind, line, endLine, key) {
    return {
      id: file.path + '#' + key, path: file.path, name, line, endLine, kind,
      changed: false, additions: 0, deletions: 0, hunks: []
    };
  }

  // Reusable parser for brace-delimited scripts. Plugins choose source extraction,
  // declaration syntax and the receivers they recognize as HTTP routers.
  function script(options = {}) {
    return context => {
      const { project, file, warnings } = contexts.get(context);
      const source = options.extract ? options.extract(context.source) : context.source;
      parseScript(project, file, source, warnings, options, context.lex);
    };
  }

  function parseScript(project, file, source, warnings, options, tokenize) {
    const lang = options.syntax || 'js';
    const tokens = tokenize(source, lang);
    if (!tokens) {
      warnings.add('部分源文件过于复杂，仅显示文件差异。');
      return;
    }
    const at = i => tokens[i]?.v;
    if (lang === 'js') bindImports(project, file, tokens);
    const classes = [], scopes = [];
    const definitions = options.inspect && new Map();
    const routeInfo = options.routeInfo?.(tokens);
    let decorator;
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i], value = t.v;
      if (!t.id) continue;
      while (scopes.length && i > scopes[scopes.length - 1].end) scopes.pop();
      while (classes.length && i > classes[classes.length - 1].end) classes.pop();
      const parent = scopes[scopes.length - 1]?.node || file.root;
      const owner = classes[classes.length - 1]?.name;
      if (['class', 'trait', 'enum'].includes(value) && tokens[i + 1]?.id) {
        let j = i + 2;
        while (j - i < 48 && at(j) && !['{', ';'].includes(at(j))) j++;
        if (at(j) === '{') classes.push({ end: tokens[j].mate, name: at(i + 1) });
        continue;
      }
      // Resolve typed properties and straightforward constructor assignments.
      if (lang === 'js' && at(i + 1) === ':' && /^[A-Z]/.test(at(i + 2))) {
        unique(file.types, value, at(i + 2));
      } else if (at(i + 1) === '=' && at(i + 2) === 'new' && tokens[i + 3]?.id) {
        unique(file.types, value.replace(/^\$/, ''), at(i + 3));
      }
      if (control.has(value) && !member.has(at(i - 1)) && at(i - 1) !== 'function') continue;
      const annotation = options.decorators && decoratorAt(tokens, i);
      if (annotation) {
        decorator = annotation;
        i = annotation.end;
        continue;
      }
      const route = options.router && routeAt(tokens, i, options, routeInfo?.get(i));
      if (route) {
        const node = makeNode(file, route.label, 'route', tokens[i - 2].line, tokens[route.end].line, i);
        node.route = route.label;
        file.symbols.push(node);
        scopes.push({ node, end: route.end });
        if (route.handler) file.refs.push({ ...route.handler, from: node, line: t.line, kind: 'route', index: i });
        continue;
      }
      const def = definition(tokens, i, lang);
      if (def && def.end > i) {
        const decorated = decorator && i - decorator.end < 40;
        const start = decorated ? decorator.start : i;
        const kind = decorated || /Controller$/i.test(owner || file.stem) ? 'controller' :
          owner || def.named === false ? 'method' : 'function';
        const node = makeNode(file, value, kind, tokens[start].line, tokens[def.end].line, i);
        if (owner) node.owner = owner;
        definitions?.set(i, node);
        if (decorated) node.route = decorator.label;
        decorator = undefined;
        file.symbols.push(node);
        scopes.push({ node, end: def.end });
        if (at(i - 1) === 'default' || at(i - 2) === 'default' || at(i - 3) === 'default') file.defaultExport = node;
      } else if (at(i + 1) === '(' && at(i - 1) !== '@') {
        let receiver;
        if (member.has(at(i - 1))) {
          receiver = at(i - 2);
          if (receiver === ')') {
            const open = tokens[i - 2].mate;
            if (at(i - 3) === 'class') receiver = at(i - 5);
            else if (at(open - 2) === 'new') receiver = at(open - 1);
          }
        }
        file.refs.push({ from: parent, name: value, receiver, line: t.line, kind: 'call', index: i });
      }
    }
    options.inspect?.(tokens, file, definitions);
  }

  // Plugin authors can either reuse script() or supply their own parser.
  function parse(project, file, source, warnings) {
    let tokens;
    const context = {
      path: file.path, source, root: file.root,
      lex(text, language) {
        file.source = text;
        file.syntax = language;
        return tokens = lex(text, language);
      },
      metadata: file.metadata = Object.create(null),
      symbol({ name, line, endLine, kind = 'function', owner, route, defaultExport }) {
        if (!name || !Number.isInteger(line) || line < 1 || !Number.isInteger(endLine) || endLine < line) {
          throw new TypeError('无效的符号范围');
        }
        const node = makeNode(file, name, kind, line, endLine, file.symbols.length);
        if (owner) node.owner = owner;
        if (route) node.route = route;
        if (defaultExport) file.defaultExport = node;
        file.symbols.push(node);
        return node;
      },
      reference({ from = file.root, name, receiver, line, kind = 'call' }) {
        file.refs.push({ from, name, receiver, line, kind });
      },
      dependency(spec, line, local, name = 'default') {
        const target = moduleFile(project, file.path, spec);
        if (target) file.dependencies.set(target, line);
        if (local) file.imports.set(local, { target, name });
      }
    };
    contexts.set(context, { project, file, warnings });
    try {
      file.plugin.analyze(context);
    } catch {
      warnings.add(file.plugin.name + ' 插件解析部分文件失败，已回退到文件差异。');
      file.symbols.length = file.refs.length = 0;
      file.dependencies.clear();
      file.defaultExport = undefined;
      file.parseFailed = true;
    } finally {
      contexts.delete(context);
    }
    if (tokens && !file.parseFailed && globalThis.branchTraceConstants) {
      file.symbols.sort((a, b) => a.line - b.line || b.endLine - a.endLine);
      try { branchTraceConstants.scan(file, tokens, makeNode); }
      catch { warnings.add('部分常量无法解析。'); }
    }
  }

  // Move monotonically through symbol ranges and the unified diff together.
  // A hunk can touch several methods. Context lines never count as edits.
  function attribute(file, input) {
    const active = [], removed = input.status === 'D';
    let index = 0, hunk = -1, line = 0;
    function owner(at) {
      while (index < file.symbols.length && file.symbols[index].line <= at) {
        active.push(file.symbols[index++]);
      }
      while (active.length && active[active.length - 1].endLine < at) active.pop();
      return active[active.length - 1] || file.root;
    }
    let adds = 0, deletes = 0;
    const patch = (input.patch || '').split('\n');
    for (let i = 0; i < patch.length; i++) {
      const row = patch[i];
      if (row.startsWith('@@ ')) {
        const span = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(row);
        hunk++;
        if (span) line = removed ? Number(span[1]) : Number(span[2]) + (span[3] === '0' ? 1 : 0);
      } else if (hunk >= 0 && row[0] === ' ') {
        line++;
      } else if (hunk >= 0 && (row[0] === '+' || row[0] === '-')) {
        // Pair the rows in a replacement before advancing the new line cursor.
        // A pure deletion has no new rows and is anchored at its insertion point.
        let plus = 0, minus = 0;
        while (i < patch.length) {
          if (patch[i][0] === '+') plus++;
          else if (patch[i][0] === '-') minus++;
          else if (patch[i][0] !== '\\') break;
          i++;
        }
        i--;
        const length = removed ? minus : plus;
        for (let k = 0; k < Math.max(plus, minus); k++) {
          let node = owner(line + Math.min(k, Math.max(0, length - 1)));
          if (!length && node.line === line) node = file.root;
          node.changed = true;
          if (node.hunks[node.hunks.length - 1] !== hunk) node.hunks.push(hunk);
          if (k < plus) node.additions++;
          if (k < minus) node.deletions++;
        }
        adds += plus;
        deletes += minus;
        line += length;
      }
    }
    if ((!adds && !deletes) || input.additions > adds || input.deletions > deletes) {
      file.root.changed = true;
      file.root.additions += Math.max(0, (input.additions || 0) - adds);
      file.root.deletions += Math.max(0, (input.deletions || 0) - deletes);
    }
  }

  function symbolKey(file, name) {
    return file.plugin?.caseInsensitive ? name.toLowerCase() : name;
  }

  function indexSymbols(project, file) {
    for (const node of file.symbols) {
      if (node.kind === 'route' || node.kind === 'constant') continue;
      const key = symbolKey(file, node.name);
      unique(file.local, key, node);
      const globalKey = file.family + ':' + key;
      unique(project.members, globalKey + ':' + names(node.owner || file.stem), node);
      if (!node.owner && node.kind !== 'method') unique(project.functions, globalKey, node);
    }
  }

  function resolve(project, file, ref) {
    if (!ref.name) return;
    const key = symbolKey(file, ref.name);
    const globalKey = file.family + ':' + key;
    if (ref.receiver) {
      const base = ref.receiver.replace(/^\$/, '');
      if (['this', 'self', 'static'].includes(base)) {
        if (ref.from.owner) return project.members.get(globalKey + ':' + names(ref.from.owner));
        return file.local.get(key);
      }
      const type = file.types.get(base) || base;
      const binding = file.imports.get(type);
      if (binding) return binding.target?.local.get(key);
      return project.members.get(globalKey + ':' + names(type));
    }
    const binding = file.imports.get(ref.name);
    if (binding) {
      const { target, name } = binding;
      if (!target) return;
      if (name === 'default') return target.defaultExport || target.local.get(key);
      return target.local.get(symbolKey(target, name));
    }
    if (file.local.has(key)) return file.local.get(key);
    return project.functions.get(globalKey);
  }

  function connect(project, warnings) {
    const forward = new Map(), reverse = new Map(), grouped = new Map();
    function link(from, to, kind, line, callName) {
      if (!to || from === to) return;
      if (!forward.has(from)) forward.set(from, new Map());
      if (forward.get(from).has(to)) return;
      const edge = { from: from.id, to: to.id, kind, line };
      if (callName && callName !== to.name) edge.callName = callName;
      forward.get(from).set(to, edge);
      if (!reverse.has(to)) reverse.set(to, []);
      reverse.get(to).push(from);
    }
    for (const file of project.paths.values()) {
      if (file.plugin?.connect && !file.parseFailed) {
        if (!grouped.has(file.plugin)) grouped.set(file.plugin, []);
        grouped.get(file.plugin).push(file);
      }
      const linked = new Set();
      for (const ref of file.refs) {
        const to = resolve(project, file, ref);
        if (to) {
          linked.add(to.path);
          link(ref.from, to, ref.kind, ref.line);
        }
      }
      // Preserve a module import when the edit is outside any callable symbol.
      for (const [target, line] of file.dependencies) {
        if (target.root.changed && !linked.has(target.path)) link(file.root, target.root, 'import', line);
      }
    }
    // Language plugins may add edges that require a project-wide symbol index.
    for (const [plugin, files] of grouped) {
      try {
        plugin.connect(files.map(file => file.declarations?.length ?
          { ...file, symbols: file.symbols.filter(n => n.kind !== 'constant') } : file), link, lex);
      } catch {
        warnings.add(plugin.name + ' 插件未能解析全部跨文件引用，部分链路可能缺失。');
      }
    }
    try { globalThis.branchTraceConstants?.connect(project, link, lex); }
    catch { warnings.add('部分常量无法解析。'); }
    return { forward, reverse };
  }

  // Count each changed node once per endpoint, including shared callees and
  // recursive calls. This runs in the worker, before the graph's display cap.
  function endpointImpact(root, forward, keep) {
    const seen = new Set([root]);
    const impact = { additions: 0, deletions: 0, methods: 0, changes: 0 };
    for (const node of seen) {
      if (node.changed) {
        impact.additions += node.additions;
        impact.deletions += node.deletions;
        impact.changes++;
        if (node.kind === 'function' || node.kind === 'method' || node.kind === 'controller') impact.methods++;
      }
      for (const next of forward.get(node)?.keys() || []) {
        if (keep.has(next) && !next.contextOnly) seen.add(next);
      }
    }
    return impact;
  }

  function trace(project, warnings) {
    const { forward, reverse } = connect(project, warnings);
    const routes = new Set(), keep = new Set(), endpoints = [];
    for (const file of project.paths.values()) {
      if (file.root.changed) keep.add(file.root);
      for (const node of file.symbols) {
        if (node.route) {
          routes.add(node);
          endpoints.push(node);
        }
        if (node.changed) keep.add(node);
      }
    }
    // Growing sets act as iterative queues, so deep call chains and cycles are safe.
    for (const node of routes) {
      for (const to of forward.get(node)?.keys() || []) routes.add(to);
    }
    for (const node of keep) {
      for (const from of reverse.get(node) || []) {
        if (!routes.has(node) || routes.has(from)) keep.add(from);
      }
    }
    // Include definitions used by these paths, without following unrelated
    // callers of unchanged constants back into the graph.
    for (const node of keep) {
      for (const [to, edge] of forward.get(node) || []) {
        if (edge.kind !== 'constant' || keep.has(to) || to.kind !== 'constant') continue;
        to.contextOnly = true;
        keep.add(to);
      }
    }
    const nodes = [...keep], edges = [], entries = [], reached = new Set();
    const visit = root => {
      if (reached.has(root)) return;
      if (root.route) root.impact = endpointImpact(root, forward, keep);
      entries.push(root.id);
      const queue = [root];
      reached.add(root);
      for (let i = 0; i < queue.length; i++) {
        for (const target of forward.get(queue[i])?.keys() || []) {
          if (!keep.has(target) || reached.has(target)) continue;
          reached.add(target);
          queue.push(target);
        }
      }
    };
    for (const node of nodes) {
      for (const [to, edge] of forward.get(node) || []) if (keep.has(to)) edges.push(edge);
    }
    for (const node of endpoints) if (keep.has(node)) visit(node);
    const roots = nodes.filter(node => !(reverse.get(node) || []).some(from => keep.has(from)));
    for (const node of roots) if (node.kind !== 'file') visit(node);
    for (const node of roots) if (node.kind === 'file') visit(node);
    // Prefer callers in the unreached components (cycles have no ordinary root).
    for (let i = nodes.length - 1; i >= 0; i--) visit(nodes[i]);
    // Keep a small structural sample before discarding the unchanged graph.
    // A clean branch should still have a useful project overview.
    const sample = [];
    const symbol = n => ({path:n.path, name:n.name, owner:n.owner, route:n.route, kind:n.kind});
    function collect(list, count) {
      const stride = Math.max(1, list.length / count);
      for (let i=0; i<count && i*stride<list.length; i++) {
        const n = list[Math.floor(i*stride)];
        const calls = [];
        for (const to of forward.get(n)?.keys() || []) {
          if (to.kind === 'constant') continue;
          calls.push(symbol(to));
          if (calls.length === 4) break;
        }
        sample.push({entry:symbol(n), calls});
      }
    }
    collect(endpoints, 20);
    const methods = [];
    for (const file of project.paths.values()) {
      const method = file.symbols.find(n => !n.route && n.kind !== 'constant' && forward.has(n));
      if (method) methods.push(method);
    }
    collect(methods, 32-sample.length);
    return { nodes, edges, entries, sample, warnings: [...warnings] };
  }

  function sourceFile(path, plugin) {
    return {
      path, plugin, stem: stem(baseName(path)), family: plugin?.family || plugin?.id,
      symbols: [], refs: [], local: new Map(), types: new Map(), imports: new Map(), dependencies: new Map()
    };
  }

  // Use the same language parser on both revisions. Only carry the matched
  // source span to the UI, never another copy of the repository or its AST.
  function matchBase(project, file, input) {
    if (!file.plugin || file.parseFailed || ['A', '?', 'D'].includes(input.status) ||
        !file.symbols.some(node => node.changed && node.kind !== 'route')) return;
    const diff = globalThis.branchTraceReverse?.(input);
    if (!diff) return;
    const base = sourceFile(input.oldPath || file.path, file.plugin);
    base.root = makeNode(base, baseName(base.path), 'file', 1, diff.old.length, 'file');
    const warnings = new Set();
    parse(project, base, diff.old.join('\n'), warnings);
    if (warnings.size || base.parseFailed) return;
    const key = node => node.kind === 'constant' ? 'const:' + (node.owner || '') + '#' + node.name :
      symbolKey(file, (node.owner || '') + '#' + node.name);
    file.inserted = diff.inserted;
    file.oldDeclarations = new Set((base.declarations || []).map(d => d.key));
    // When several declarations share one edited line, assign the hunk to
    // the changed initializer rather than whichever symbol sorted last.
    if (file.declarations?.some(d => d.value)) {
      const values = new Map((base.declarations || []).map(d => [d.key, d.value]));
      const changedRows = new Map(), methods = new Map(), affected = new Map();
      for (const node of file.symbols) {
        if (node.line !== node.endLine || !diff.inserted.has(node.line)) continue;
        if (node.changed) changedRows.set(node.line, node);
        if (node.kind !== 'constant') unique(methods, node.line, node);
      }
      for (const d of file.declarations) {
        if (!d.value || !changedRows.has(d.line)) continue;
        if (values.get(d.key) === d.value) d.sameValue = true;
        else if (!d.local) {
          if (!affected.has(d.line)) affected.set(d.line, []);
          affected.get(d.line).push(d.node);
        }
      }
      for (const d of file.declarations) {
        if (!d.sameValue || d.local || changedRows.get(d.line) !== d.node) continue;
        const targets = affected.get(d.line) || [methods.get(d.line) || file.root];
        const source = d.node;
        targets.forEach((target,i) => {
          target.changed = true;
          target.hunks = [...new Set([...target.hunks, ...source.hunks])];
          if (!i) { target.additions += source.additions; target.deletions += source.deletions; }
        });
        source.changed = false;
        source.hunks = [];
        source.additions = source.deletions = 0;
      }
    }
    const prior = new Map(), overloads = new Map(), current = new Map();
    for (const node of base.symbols) {
      if (node.kind === 'route') continue;
      unique(prior, key(node), node);
      if (node.arity != null) unique(overloads, key(node) + '/' + node.arity, node);
    }
    for (const node of file.symbols) if (node.kind !== 'route') unique(current, key(node), node);
    for (const node of file.symbols) {
      if (!node.changed || node.kind === 'route') continue;
      const id = key(node);
      let old = prior.get(id);
      if (old === null || current.get(id) === null) {
        if (node.arity == null) continue;
        old = overloads.get(id + '/' + node.arity);
      }
      if (old) node.baseRange = [old.line, old.endLine];
      else if (old !== null && diff.inserted.has(node.line)) node.baseRange = [];
    }
  }

  function analyzeTrace(snapshot) {
    const project = { paths: new Map(), modules: new Map(), functions: new Map(), members: new Map() };
    const warnings = new Set();
    for (const input of snapshot.files) {
      const { path } = input;
      const extension = path.includes('.') ? path.slice(path.lastIndexOf('.') + 1).toLowerCase() : '';
      const plugin = byExtension.get(extension);
      if (!input.changed && !plugin) continue;
      const file = sourceFile(path, plugin);
      project.paths.set(path, file);
      if (plugin) unique(project.modules, stem(path), file);
    }
    for (const input of snapshot.files) {
      const file = project.paths.get(input.path);
      if (!file) continue;
      const source = input.content || '';
      file.status = input.status;
      if (file.plugin?.connect) file.source = source;
      const lines = 1 + (source.match(/\n/g) || []).length;
      file.root = makeNode(file, baseName(file.path), 'file', 1, lines, 'file');
      if (file.plugin && source) parse(project, file, source, warnings);
      file.symbols.sort((a, b) => a.line - b.line || b.endLine - a.endLine);
      if (input.changed) {
        attribute(file, input);
        matchBase(project, file, input);
      }
      indexSymbols(project, file);
    }
    return trace(project, warnings);
  }

  globalThis.BranchTrace = Object.freeze({
    register, script,
    extensions: () => [...byExtension.keys()],
    plugins: () => [...plugins.values()].map(p => ({ ...p, extensions: [...p.extensions] }))
  });
  globalThis.analyzeTrace = analyzeTrace;
})();
