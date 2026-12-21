(() => {
  'use strict';

  const controls = new Set('if for while switch try catch synchronized new return throw assert this super'.split(' '));
  const verbs = new Set('GET POST PUT PATCH DELETE HEAD OPTIONS TRACE'.split(' '));
  // Equal-arity overloads and multiple implementations need type information
  // that is unavailable to the source-only analyzer.
  function unique(map, name, value) {
    if (!map.has(name) || map.get(name) === value) map.set(name, value);
    else map.set(name, null);
  }

  function analyze({ source, lex, symbol, metadata: unit }) {
    const t = lex(source, 'java');
    if (!t) throw new RangeError('Java token limit');
    const at = i => t[i]?.v;
    Object.assign(unit, {
      pkg: '', imports: new Map(), wildcards: new Set(), statics: new Map(), classes: []
    });

    function qualified(i) {
      let start = i;
      while (start > i - 64 && at(start - 1) === '.' && t[start - 2]?.id) start -= 2;
      return t.slice(start, i + 1).map(token => token.v).join('');
    }

    // Read the declared type before a field, parameter or local variable.
    function typeBefore(i) {
      let j = i - 1;
      if (at(j) === '>') {
        let depth = 1;
        while (depth && --j >= 0 && i - j < 96) {
          if (at(j) === '>') depth++;
          if (at(j) === '<') depth--;
        }
        j--;
      }
      if (!t[j]?.id || controls.has(at(j)) || at(j) === 'case') return;
      if (at(j) === 'var') return at(i + 2) === 'new' ? at(i + 3) : undefined;
      return qualified(j);
    }

    function arity(open, bindings) {
      const end = t[open].mate;
      if (end <= open + 1) return 0;
      let count = 1, depth = 0;
      for (let j = open + 1; j <= end; j++) {
        if (t[j].mate > j) { j = t[j].mate; continue; }
        if (bindings && at(j) === '<') depth++;
        if (depth && at(j) === '>') depth--;
        if (depth || (at(j) !== ',' && j !== end)) continue;
        if (bindings && t[j - 1]?.id) bindings.set(at(j - 1), typeBefore(j - 1));
        if (j < end) count++;
      }
      return count;
    }

    // Only read literal path arguments. Annotation metadata such as produces,
    // consumes or name must not be mistaken for the URL.
    function annotation(i, route) {
      let j = i + 1;
      while (at(j + 1) === '.' && t[j + 2]?.id) j += 2;
      const name = at(j);
      const end = at(j + 1) === '(' && t[j + 1].mate > j ? t[j + 1].mate : j;
      const mapping = /^(Get|Post|Put|Delete|Patch|Request)Mapping$/.exec(name);
      if (verbs.has(name)) route.verb = name;
      if (!mapping && name !== 'Path') return end;
      if (mapping) {
        route.mapped = true;
        if (mapping[1] !== 'Request') route.verb = mapping[1].toUpperCase();
      }
      for (let k = j + 2; k < end; k++) {
        if (k !== j + 2 && at(k - 1) !== ',') continue;
        const key = at(k + 1) === '=' ? at(k) : 'value';
        if (at(k + 1) === '=') k += 2;
        const first = k + (at(k) === '{' ? 1 : 0);
        if (key === 'method') {
          const verb = at(first) === 'RequestMethod' ? at(first + 2) : at(first);
          if (verbs.has(verb)) route.verb = verb;
        } else if (key === 'path' || key === 'value') {
          route.path = t[first]?.literal;
          if (route.path === undefined || ![')', ',', '}'].includes(at(first + 1))) route.dynamic = true;
        }
        if (t[k]?.mate > k) k = t[k].mate;
      }
      return end;
    }

    function calls(owner, from, start, end, locals) {
      for (let i = start; i < end; i++) {
        if (!t[i].id || controls.has(at(i))) continue;
        if (['=', ';', ':'].includes(at(i + 1))) {
          const type = typeBefore(i);
          if (type) unique(locals, at(i), type);
        }
        if (at(i + 1) !== '(' || t[i + 1].mate <= i || at(i - 1) === '@') continue;
        const name = at(i);
        let type, field;
        if (at(i - 1) === '.') {
          const receiver = at(i - 2);
          if (receiver === ')') {
            const open = t[i - 2].mate;
            if (at(open - 2) !== 'new') continue;
            type = at(open - 1);
          } else if (!t[i - 2]?.id) continue;
          else if (at(i - 3) === '.') {
            if (at(i - 4) === 'this') field = receiver;
            else type = qualified(i - 2);
          } else if (locals.has(receiver)) {
            type = locals.get(receiver);
            if (!type) continue;
          } else field = receiver;
        } else if (at(i - 1) === 'new') type = name;
        else type = unit.statics.get(name) || 'this';
        owner.calls.push({ from, type, field, key: name + '/' + arity(i + 1), line: t[i].line });
      }
    }

    // At each class level skip complete method bodies and initializer blocks.
    // Nested types keep their own fields and method tables.
    function declarations(start, end, parent, level = 0) {
      if (level > 32) return;
      let first = start, route = {};
      for (let i = start; i < end; i++) {
        const v = at(i);
        if (v === '@') { i = annotation(i, route); continue; }
        if (v === 'package' || v === 'import') {
          let last = i;
          while (last < end && at(last + 1) !== ';') last++;
          const spec = qualified(last);
          if (v === 'package') unit.pkg = spec + '.';
          else if (at(i + 1) === 'static') unique(unit.statics, at(last), qualified(last - 2));
          else if (at(last) === '*') unit.wildcards.add(spec.slice(0, -1));
          else unique(unit.imports, at(last), spec);
          i = last;
          continue;
        }
        if (['class', 'interface', 'record', 'enum'].includes(v) && t[i + 1]?.id) {
          const name = at(i + 1), owner = {
            unit, name, full: (parent ? parent.full + '.' : unit.pkg) + name, route,
            fields: new Map(), methods: new Map(), calls: [], bases: [], endpoints: []
          };
          unit.classes.push(owner);
          let j = i + 2, depth = 0, inherits = false;
          if (v === 'record' && at(j) === '(') arity(j, owner.fields);
          for (; j < end && !['{', ';'].includes(at(j)); j++) {
            if (t[j].mate > j) { j = t[j].mate; continue; }
            if (at(j) === '<') depth++;
            if (at(j) === '>') depth--;
            if (depth) continue;
            if (['implements', 'extends'].includes(at(j))) inherits = true;
            else if (inherits && t[j].id && at(j + 1) !== '.') owner.bases.push(qualified(j));
          }
          if (at(j) === '{' && t[j].mate > j) declarations(j + 1, t[j].mate, owner, level + 1);
          i = t[j]?.mate > j ? t[j].mate : j;
        } else if (parent && t[i].id && at(i + 1) === '(' && t[i + 1].mate > i) {
          let j = t[i + 1].mate + 1;
          if (at(j) === 'throws') while (j < end && !['{', ';'].includes(at(j))) j++;
          const body = at(j) === '{' && t[j].mate > j;
          if (!body && at(j) !== ';') { i = t[i + 1].mate; continue; }
          const base = parent.route, verb = route.verb || base.verb || 'ANY';
          const path = [base.path, route.path].filter(Boolean).join('/').replace(/\/{2,}/g, '/');
          const label = (route.verb || route.mapped) && !route.dynamic && !base.dynamic ?
            verb + ' ' + (path.startsWith('/') ? path : '/' + path) : undefined;
          const last = body ? t[j].mate : j;
          if (label || body) {
            const node = symbol({
              name: v, owner: parent.name, route: label, kind: label ? 'controller' : 'method',
              line: t[first].line, endLine: t[last].line
            });
            const locals = new Map();
            node.arity = arity(i + 1, locals);
            const key = v + '/' + node.arity;
            if (body) {
              unique(parent.methods, key, node);
              calls(parent, node, j + 1, last, locals);
            } else parent.endpoints.push({ from: node, key });
          }
          i = last;
        } else if (v === '=' && parent) {
          // A method call in a field initializer is not a method declaration.
          while (i < end && at(i) !== ';') i = t[i].mate > i ? t[i].mate + 1 : i + 1;
        } else if (v === '{' && t[i].mate > i) i = t[i].mate;
        else if (v !== ';') {
          if (parent && t[i].id && [';', '='].includes(at(i + 1))) {
            const type = typeBefore(i);
            if (type) parent.fields.set(v, type);
          }
          continue;
        }
        first = i + 1;
        route = {};
      }
    }
    declarations(0, t.length);
  }

  function connect(files, link) {
    const classes = new Map(), implementations = new Map();
    const owners = files.flatMap(file => file.metadata?.classes || []);
    for (const owner of owners) unique(classes, owner.full, owner);

    function qualify(owner, type) {
      if (!type) return;
      if (type === 'this' || type === owner.name) return owner.full;
      if (type.includes('.')) return type;
      const { pkg, imports, wildcards } = owner.unit;
      if (imports.has(type)) return imports.get(type);
      if (classes.has(owner.full + '.' + type)) return owner.full + '.' + type;
      if (classes.has(pkg + type)) return pkg + type;
      let match;
      for (const prefix of wildcards) {
        if (!classes.has(prefix + type)) continue;
        if (match) return;
        match = prefix + type;
      }
      return match || pkg + type;
    }

    for (const owner of owners) {
      owner.bases = owner.bases.map(type => qualify(owner, type)).filter(Boolean);
      for (const base of owner.bases) unique(implementations, base, owner);
    }
    for (const owner of owners) {
      for (const { from, key } of owner.endpoints) {
        const target = implementations.get(owner.full)?.methods.get(key);
        if (target) link(from, target, 'call', from.line);
      }
      for (const { from, key, type, field, line } of owner.calls) {
        const receiver = type || owner.fields.get(field) || field;
        const full = receiver === 'super' ? owner.bases[0] : qualify(owner, receiver);
        if (!full || classes.get(full) === null) continue;
        const target = classes.get(full);
        let method = target?.methods.get(key);
        if (method === undefined) method = implementations.get(full)?.methods.get(key);
        if (method === undefined && target?.bases.length === 1) method = classes.get(target.bases[0])?.methods.get(key);
        if (method) link(from, method, 'call', line);
      }
    }
  }

  BranchTrace.register({ id: 'java', name: 'Java', extensions: ['java'], analyze, connect });
})();
