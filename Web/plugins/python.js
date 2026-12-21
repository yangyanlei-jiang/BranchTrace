// Python scopes are indentation-based. Resolve imports against repository paths,
// never by executing Python or looking up a bare function across the project.
(() => {
  'use strict';
  const verbs = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'trace'];
  const namespace = (parent, node, indent = -1) => ({ parent, node, indent, names: new Map() });
  function bind(map, name, value) {
    if (!map.has(name)) map.set(name, value);
    else if (map.get(name) !== value && !(value?.spec && map.get(name)?.spec === value.spec)) map.set(name, null);
  }

  function analyze({ source, path, symbol, lex, metadata, root }) {
    const t = lex(source, 'python');
    if (!t) throw new Error('Python token limit');
    const lines = source.split('\n'), at = i => t[i]?.v;
    const calls = metadata.calls = [];
    const prefixes = new Map();
    const directory = path.split('/').slice(0, -1);
    let scope = metadata.module = namespace(null, root), last = 1, decorator;
    function dotted(i) {
      let name = t[i]?.id ? at(i++) : '';
      while (name && at(i) === '.' && t[i + 1]?.id) {
        name += '.' + at(i + 1);
        i += 2;
      }
      return { name, end: i };
    }

    // A leading slash marks a path relative to this repository's root.
    function imports(i, end) {
      let prefix = '';
      if (at(i++) === 'from') {
        const start = i;
        while (at(i) === '.') i++;
        const up = i - start - 1;
        if (up > directory.length) return;
        const mod = at(i) === 'import' ? { end: i } : dotted(i);
        if (at(mod.end) !== 'import') return;
        prefix = up < 0 ? '' : '/' + directory.slice(0, directory.length - up).join('.');
        if (mod.name) prefix += (prefix.length > 1 ? '.' : '') + mod.name;
        if (prefix.length > 1 || up < 0) prefix += '.';
        i = mod.end + 1;
      }
      for (; i < end; i++) {
        if (!t[i].id) continue;
        const part = dotted(i);
        i = part.end;
        const alias = at(i) === 'as' && t[i + 1]?.id;
        const name = alias ? at(++i) : part.name.split('.')[0];
        const spec = (prefix || alias) ? prefix + part.name : name;
        bind(scope.names, name, { spec });
      }
    }

    function route(i, end) {
      const { name, end: open } = dotted(i + 1);
      if (at(open) !== '(' || !name.includes('.')) return;
      let method = name.split('.').pop();
      if (![...verbs, 'route', 'api_route', 'websocket'].includes(method)) return;
      if (at(open + 2) === '=' && !['path', 'rule'].includes(at(open + 1))) return;
      const pos = at(open + 2) === '=' ? open + 3 : open + 1;
      const url = t[pos]?.literal;
      if (url == null || ![',', ')'].includes(at(pos + 1))) return;
      if (method === 'route' || method === 'api_route') {
        method = 'get';
        for (let j = pos + 1; j < end; j++) {
          if (at(j) !== 'methods' || at(j + 1) !== '=') continue;
          const close = t[j + 2]?.mate;
          const list = close > j ? t.slice(j + 3, close).map(tok => tok.literal).filter(Boolean) : [];
          method = list.join('|') || 'any';
        }
      }
      const prefix = prefixes.get(at(i + 1)) || '';
      return method.toUpperCase() + ' ' + (url ? prefix.replace(/\/$/, '') + (url.startsWith('/') ? url : '/' + url) : prefix || '/');
    }

    function annotation(i) {
      const type = dotted(i);
      if (/(^|\.)(Annotated|Optional)$/.test(type.name) && at(type.end) === '[') i = type.end + 1;
      return t[i]?.literal || dotted(i).name;
    }

    function declare(i, indent, line, end) {
      const name = at(i + 1), isClass = at(i) === 'class';
      let open = i + 2;
      if (at(open) === '[' && t[open].mate > open) open = t[open].mate + 1;
      const close = at(open) === '(' ? t[open].mate : open - 1;
      if (close < open && (!isClass || at(open) === '(')) return end;
      const owner = scope.className;
      const label = decorator?.route;
      const node = isClass ? null : symbol({
        name, owner, route: label, kind: label ? 'controller' : owner ? 'method' : 'function',
        line: decorator?.line || line, endLine: line
      });
      const child = namespace(scope, node, indent);
      bind(scope.names, name, child);
      if (isClass) child.className = name;
      for (let j = open + 1; !isClass && j < close; j++) {
        if (t[j].mate > j) { j = t[j].mate; continue; }
        if (!t[j].id || !['(', ',', '*'].includes(at(j - 1))) continue;
        const type = at(j + 1) === ':' && annotation(j + 2);
        child.names.set(at(j), owner && ['self', 'cls'].includes(at(j)) ? scope :
          type ? { alias: type, scope } : null);
      }
      scope = child;
      let j = close + 1;
      while (j < end && at(j) !== ':') j = t[j].mate > j ? t[j].mate + 1 : j + 1;
      return j + 1;
    }

    function assignment(i, end) {
      const target = dotted(i), parts = target.name.split('.');
      let j = target.end;
      if (j >= end || !['=', ':'].includes(at(j)) || at(j + 1) === '=') return;
      let owner = scope;
      if (parts.length > 1) {
        if (parts.length !== 2 || parts[0] !== 'self' || !scope.parent?.className) return;
        owner = scope.parent;
      }
      const name = parts.pop(), rhs = dotted(j + 1);
      const alias = at(j) === ':' ? annotation(j + 1) : (at(rhs.end) === '(' || rhs.end === end) && rhs.name;
      bind(owner.names, name, alias ? { alias, scope } : null);
      if (/(^|\.)(APIRouter|Blueprint)$/.test(rhs.name)) {
        for (j = rhs.end; j < end; j++) {
          if (['prefix', 'url_prefix'].includes(at(j)) && at(j + 1) === '=' && t[j + 2]?.literal)
            prefixes.set(name, t[j + 2].literal);
        }
      }
    }

    function inspect(i, end) {
      if (i >= end) return;
      assignment(i, end);
      for (; i < end; i++) {
        if (!t[i].id || at(i + 1) !== '(' || t[i + 1].mate < 0) continue;
        const line = t[i].line;
        if (['path', 're_path'].includes(at(i))) {
          let pos = i + 2;
          if (at(pos) === 'r') pos++;
          const url = t[pos]?.literal, view = dotted(pos + 2);
          if (url != null && at(pos + 1) === ',' && view.name && view.end <= t[i + 1].mate) {
            const asView = view.name.endsWith('.as_view');
            if (asView || [',', ')'].includes(at(view.end))) {
              const label = 'ANY /' + url.replace(/^\//, '');
              const from = symbol({ name: label, route: label, kind: 'route', line, endLine: t[t[i + 1].mate].line });
              calls.push({ from, scope, line, route: true, name: view.name.replace(/\.as_view$/, ''), asView });
              i = t[i + 1].mate;
              continue;
            }
          }
        }
        // Resolve a.b(), self.a.b() and Service().method() without guessing
        // return types of arbitrary functions.
        let j = i, name = at(i);
        while (at(j - 1) === '.' && i - j < 64) {
          j -= 2;
          if (at(j) === ')') j = t[j].mate - 1;
          if (!t[j]?.id) { name = ''; break; }
          name = at(j) + '.' + name;
        }
        if (name && at(j - 1) !== '.') calls.push({ from: scope.node || root, scope, name, line });
      }
    }

    // Only dedent at a logical statement boundary. Continuation lines inside
    // matched delimiters can have any indentation, including zero.
    function dedent(indent) {
      while (scope.parent && scope.indent >= indent) {
        if (scope.node) scope.node.endLine = last;
        scope = scope.parent;
      }
    }
    for (let i = 0; i < t.length;) {
      const line = t[i].line, indent = lines[line - 1].match(/^[ \t]*/)[0].replace(/\t/g, '        ').length;
      dedent(indent);
      let end = i;
      do {
        if (t[end].mate > end) end = t[end].mate;
        end++;
      } while (end < t.length && (at(end - 1) === '\\' || t[end].line === (t[end - 1].endLine || t[end - 1].line)));
      last = t[end - 1].endLine || t[end - 1].line;
      const start = at(i) === 'async' ? i + 1 : i;
      if (at(i) === '@') {
        if (!decorator) decorator = { line };
        decorator.route = route(i, end) || decorator.route;
      } else {
        if (['class', 'def'].includes(at(start)) && t[start + 1]?.id) inspect(declare(start, indent, line, end), end);
        else if (['import', 'from'].includes(at(i))) imports(i, end);
        else inspect(i, end);
        decorator = undefined;
      }
      i = end;
    }
    dedent(-1);
  }

  function connect(files, link) {
    const exact = new Map(), suffix = new Map();
    for (const file of files) {
      if (!file.metadata?.module) continue;
      const path = file.path.replace(/\.py$/i, '').replace(/\/__init__$/, '').replace(/\//g, '.');
      bind(exact, path, file.metadata.module);
      // Absolute imports can start below a source root such as src/. Allow a
      // partial match only when it identifies exactly one repository module.
      for (let i = path.indexOf('.'); i >= 0; i = path.indexOf('.', i + 1))
        bind(suffix, path.slice(i + 1), file.metadata.module);
    }
    function resolve(scope, name, depth = 0) {
      if (depth > 16 || name.length > 1024) return;
      const parts = name.split('.'), first = parts.shift();
      while (scope && !scope.names.has(first)) {
        scope = scope.parent;
        if (scope?.className) scope = scope.parent;
      }
      let value = scope?.names.get(first);
      for (let hops = 0; value && hops < 32; hops++) {
        if (value.alias) return resolve(value.scope, [value.alias, ...parts].join('.'), depth + 1);
        if (value.spec) {
          if (value.spec.length > 1024) return;
          const relative = value.spec.startsWith('/');
          const module = (relative ? value.spec.slice(1) : value.spec).split('.').concat(parts);
          if (module.length > 64) return;
          parts.length = 0;
          let key = module.join('.');
          while (module.length && !exact.has(key) && (relative || !suffix.has(key))) {
            parts.unshift(module.pop());
            key = module.join('.');
          }
          value = exact.has(key) ? exact.get(key) : !relative && suffix.get(key);
        } else if (parts.length) value = value.names.get(parts.shift());
        else return value;
      }
    }
    for (const file of files) {
      for (const call of file.metadata?.calls || []) {
        const target = resolve(call.scope, call.name);
        if (call.asView && target?.className) {
          for (const method of [...verbs, 'dispatch']) link(call.from, target.names.get(method)?.node, 'route', call.line);
        } else {
          const node = target?.className ? target.names.get('__init__')?.node : target?.node;
          if (node && node.kind !== 'file') link(call.from, node, call.route ? 'route' : 'call', call.line, call.name.split('.').pop());
        }
      }
    }
  }
  BranchTrace.register({ id: 'python', name: 'Python', extensions: ['py'], analyze, connect });
})();
