// Go imports name packages, not files. Parse once, then link after collecting
// all package members, receiver types, struct fields and factory return types.
(() => {
  'use strict';
  const verbs = /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS|CONNECT|TRACE|ANY)$/;
  const join = (base, path) => base.replace(/\/$/, '') + '/' + path.replace(/^\//, '');

  function analyze({ source, root, symbol, lex, metadata: data }) {
    const t = lex(source, 'go');
    if (!t) throw new Error('Go token limit');
    const at = i => t[i]?.v;
    const after = i => t[i]?.mate > i ? t[i].mate + 1 : i + 1;
    const generic = i => at(i) === '[' ? after(i) : i;
    const scopes = [{ end: t.length, node: root, vars: new Map() }];
    const scope = () => scopes[scopes.length - 1];
    const lookup = name => {
      for (let i = scopes.length - 1; i >= 0 && scopes.length - i <= 32; i--) {
        if (scopes[i].vars.has(name)) return scopes[i].vars.get(name);
      }
    };
    data.imports = [];
    data.fields = [];
    data.results = new Map();
    data.calls = [];

    function type(i) {
      if (at(i) === '*' || at(i) === '&') i++;
      if (!t[i]?.id) return;
      const qualifier = at(i + 1) === '.' ? at(i) : '';
      if (qualifier) i += 2;
      if (t[i]?.id) return { qualifier, name: at(i), next: generic(i + 1) };
    }

    // A field or parameter type applies to all names in "a, b *pkg.T".
    function bindings(start, end, field, add) {
      for (let i = start; i < end;) {
        if (!t[i].id) { i = after(i); continue; }
        const names = [at(i++)];
        while (i + 1 < end && at(i) === ',' && t[i + 1].id) {
          names.push(at(i + 1));
          i += 2;
        }
        const value = i < end && (!field || t[i].line === t[i - 1].line) ? type(i) : null;
        if (value) {
          for (const name of names) add(name, value);
          i = value.next;
        }
        while (i < end && at(i) !== ',' && at(i) !== ';' && (!field || t[i].line === t[i - 1].line)) i = after(i);
      }
    }

    function declaration(start) {
      let i = start + 1, receiver, owner;
      if (at(i) === '(') {
        const close = t[i].mate;
        if (close <= i) return;
        const named = t[i + 1].id && ![')', '['].includes(at(i + 2));
        receiver = named ? at(i + 1) : null;
        owner = type(i + (named ? 2 : 1))?.name;
        i = close + 1;
      }
      const name = at(i), params = generic(i + 1);
      if (!t[i]?.id || at(params) !== '(' || t[params].mate <= params) return;
      const result = t[params].mate + 1;
      let body = result;
      while (body < t.length && body - result < 100 && !['{', ';', 'func'].includes(at(body))) {
        if (t[body].line > t[body - 1].line) return;
        if (['struct', 'interface'].includes(at(body)) && at(body + 1) === '{') body++;
        body = after(body);
      }
      const end = t[body]?.mate;
      if (at(body) !== '{' || !(end > body)) return;
      const node = symbol({ name, owner, kind: owner ? 'method' : 'function',
        line: t[start].line, endLine: t[end].line });
      const vars = new Map();
      if (receiver) vars.set(receiver, { name: owner });
      bindings(params + 1, result - 1, false, (name, value) => vars.set(name, value));
      const returns = type(result + (at(result) === '(' ? 1 : 0));
      if (returns) data.results.set(node, returns);
      scopes.push({ end, node, vars });
      return body;
    }

    function groupPrefix(i, depth = 0) {
      if (t[i]?.id) return lookup(at(i))?.prefix;
      const open = t[i]?.mate;
      if (at(i) !== ')' || at(open - 1) !== 'Group' || depth >= 12) return null;
      const base = groupPrefix(open - 3, depth + 1), part = t[open + 1]?.literal;
      if (base === null || part == null || ![')', ','].includes(at(open + 2)) || base?.length > 2048) return null;
      return join(base || '', part);
    }

    function bind(i) {
      const name = at(i);
      if (at(i - 1) === 'var' && at(i + 1) !== '=') {
        scope().vars.set(name, type(i + 1) || null);
        return;
      }
      const eq = i + (at(i + 1) === ':' ? 2 : 1);
      if (at(eq) !== '=' || at(eq + 1) === '=' || at(i - 1) === '.') return;
      const rhs = eq + 1;
      let value = type(rhs);
      if (value?.name === 'Group' && at(value.next) === '(') {
        let last = t[value.next].mate;
        while (last > 0 && at(last + 1) === '.' && at(last + 2) === 'Group' && at(last + 3) === '(') {
          last = t[last + 3].mate;
        }
        value = { prefix: groupPrefix(last) };
      } else if (at(rhs) === 'new' && at(rhs + 1) === '(') value = type(rhs + 2);
      else if (value && at(value.next) === '(') value.factory = true;
      else if (value && at(value.next) !== '{') value = lookup(value.name);
      scope().vars.set(name, value || null);
    }

    function call(from, i, kind) {
      const fields = [];
      for (let j = i; at(j - 1) === '.'; j -= 2) {
        if (!t[j - 2]?.id || fields.length >= 12) return;
        fields.unshift(at(j - 2));
      }
      const base = fields.length ? lookup(fields[0]) : undefined;
      data.calls.push({ from, name: at(i), fields, base, kind, line: t[i].line });
    }

    function route(i, end) {
      if (at(i - 1) !== '.' || !t[i - 2]) return;
      let verb = at(i), first = i + 2, pattern = t[first]?.literal;
      if (pattern == null || at(first + 1) !== ',') return;
      if (verb === 'Handle' || verb === 'HandleFunc') {
        // net/http supports "GET /path" as well as method-independent paths.
        const method = /^([A-Z]+)\s+(\/.*)$/.exec(pattern);
        if (method) [, verb, pattern] = method;
        else if (verbs.test(pattern) && t[first + 2]?.literal && at(first + 3) === ',') {
          verb = pattern;
          first += 2;
          pattern = t[first].literal;
        } else {
          verb = at(end + 2) === 'Methods' ? t[end + 4]?.literal : 'ANY';
        }
      } else if (verb === 'Any') verb = 'ANY';
      if (!verbs.test(verb) || (pattern && !pattern.startsWith('/'))) return;
      const prefix = groupPrefix(i - 2);
      if (prefix === null) return;
      const route = verb + ' ' + (prefix ? (pattern ? join(prefix, pattern) : prefix) : pattern || '/');
      const node = symbol({ name: route, route, kind: 'route', line: t[i - 2].line, endLine: t[end].line });
      // Named handlers and middleware are references even without parentheses.
      for (let j = first + 2; j < end;) {
        let last = j;
        while (last < end && at(last) !== ',') last = after(last);
        let target = last - 1;
        if (at(target) === ')' && at(t[target].mate - 1) === 'HandlerFunc') target--;
        if (at(i) === 'Handle' && (at(target) === '}' || (target === j && lookup(at(j))))) {
          const base = at(target) === '}' ? type(j) : lookup(at(j));
          if (base) data.calls.push({ from: node, name: 'ServeHTTP', fields: [''], base, kind: 'route', line: t[j].line });
        } else if (t[target]?.id) call(node, target, 'route');
        j = last + 1;
      }
      scopes.push({ end, node, vars: new Map() });
      return true;
    }

    for (let i = 0; i < t.length; i++) {
      while (scope().end < i) scopes.pop();
      if (at(i) === '{' && t[i].mate > i) {
        scopes.push({ end: t[i].mate, node: scope().node, vars: new Map() });
        continue;
      }
      if (!t[i].id) continue;
      if (at(i) === 'package') { data.name = at(++i); continue; }
      if (at(i) === 'import') {
        const group = at(i + 1) === '(';
        const end = group ? t[i + 1].mate : i + (t[i + 1]?.literal ? 1 : 2);
        for (let j = i + 1; j <= end; j++) {
          if (!t[j]?.literal) continue;
          const alias = t[j - 1].id && at(j - 1) !== 'import' ? at(j - 1) : '';
          if (alias !== '_' && at(j - 1) !== '.') data.imports.push({ alias, path: t[j].literal });
        }
        if (end > i) i = end;
        continue;
      }
      if (at(i) === 'type') {
        const shape = generic(i + 2);
        if (at(shape) === 'struct' && at(shape + 1) === '{' && t[shape + 1].mate > shape) {
          const end = t[shape + 1].mate;
          bindings(shape + 2, end, true, (name, value) => data.fields.push({ owner: at(i + 1), name, value }));
          i = end;
        }
        continue;
      }
      if (at(i) === 'func' && scopes.length === 1) {
        const body = declaration(i);
        if (body) i = body;
        continue;
      }
      bind(i);
      const open = generic(i + 1);
      if (at(open) !== '(' || t[open].mate <= open || ['func', 'if', 'for', 'switch', 'return'].includes(at(i))) continue;
      if (open === i + 1 && route(i, t[open].mate)) continue;
      call(scope().node, i, 'call');
    }
  }

  function connect(files, link) {
    const packages = new Map(), directories = new Map(), suffixes = new Map(), results = new Map();
    const unique = (map, name, value) => {
      if (!map.has(name)) map.set(name, value);
      else if (map.get(name) !== value) map.set(name, null);
    };
    for (const { metadata: data, path, symbols } of files) {
      if (!data?.name) continue;
      const dir = path.slice(0, Math.max(0, path.lastIndexOf('/')));
      const key = dir + ':' + data.name;
      if (!packages.has(key)) packages.set(key, { name: data.name, members: new Map(), fields: new Map() });
      data.pkg = packages.get(key);
      if (!data.name.endsWith('_test')) {
        unique(directories, dir, data.pkg);
        // Modules may live below a monorepo root. Require at least two
        // matching path components, with no other package sharing the suffix.
        let suffix = dir;
        for (let n = 0; n < 24 && suffix.includes('/'); n++) {
          unique(suffixes, suffix, data.pkg);
          suffix = suffix.slice(suffix.indexOf('/') + 1);
        }
      }
      for (const node of symbols) {
        if (node.kind !== 'route') unique(data.pkg.members, (node.owner ? node.owner + '.' : '') + node.name, node);
      }
    }

    function resolveType(data, type) {
      if (!type) return;
      const pkg = type.qualifier ? data.aliases.get(type.qualifier) : data.pkg;
      if (!pkg) return;
      if (type.factory) return results.get(pkg.members.get(type.name));
      return { pkg, name: type.name };
    }
    for (const { metadata: data } of files) {
      if (!data?.pkg) continue;
      data.aliases = new Map();
      for (const { alias, path } of data.imports) {
        // Import paths include the module's name. Require a full directory
        // suffix, never a global fallback based on a method name alone.
        let dir = path;
        while (!directories.has(dir) && !suffixes.has(dir) && dir.includes('/')) dir = dir.slice(dir.indexOf('/') + 1);
        const pkg = directories.has(dir) ? directories.get(dir) : suffixes.get(dir);
        if (pkg) unique(data.aliases, alias || pkg.name, pkg);
      }
      for (const { owner, name, value } of data.fields) {
        unique(data.pkg.fields, owner + '.' + name, resolveType(data, value));
      }
      for (const [node, value] of data.results) results.set(node, resolveType(data, value));
    }
    for (const { metadata: data } of files) {
      if (!data?.pkg) continue;
      for (const { from, name, fields, base, kind, line } of data.calls) {
        let to;
        if (!fields.length) to = data.pkg.members.get(name);
        else if (base === undefined && fields.length === 1) to = data.aliases.get(fields[0])?.members.get(name);
        else {
          let receiver = resolveType(data, base);
          for (let j = 1; receiver && j < fields.length; j++) {
            receiver = receiver.pkg.fields.get(receiver.name + '.' + fields[j]);
          }
          if (receiver) to = receiver.pkg.members.get(receiver.name + '.' + name);
        }
        if (to) link(from, to, kind, line);
      }
    }
  }

  BranchTrace.register({ id: 'go', name: 'Go', extensions: ['go'], analyze, connect });
})();
