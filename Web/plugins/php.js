(() => {
  'use strict';

  const lower = name => name.toLowerCase();
  const short = name => name.slice(name.lastIndexOf('\\') + 1);
  const unescape = literal => literal?.replace(/\\\\/g, '\\');
  const joinName = (prefix, name) => {
    if (name?.startsWith('\\')) return name.slice(1);
    return prefix ? prefix + '\\' + name : name;
  };
  function unique(map, key, value) {
    if (!map.has(key)) map.set(key, value);
    else if (map.get(key) !== value) map.set(key, null);
  }

  // Qualified identifiers can be absolute, relative or prefixed by a use alias.
  function readName(tokens, begin) {
    let i = begin;
    if (tokens[i]?.v === '\\') i++;
    if (!tokens[i]?.id) return;
    i++;
    while (i - begin < 96 && tokens[i]?.v === '\\' && tokens[i + 1]?.id) i += 2;
    return { text: tokens.slice(begin, i).map(t => t.v).join(''), end: i };
  }

  function nameBefore(tokens, end) {
    if (!tokens[end - 1]?.id) return;
    let i = end - 1;
    while (end - i < 96 && tokens[i - 1]?.v === '\\') {
      i--;
      const prev = tokens[i - 1];
      if (!prev?.id || /^(?:new|return|extends|throw|use|instanceof|public|private|protected|readonly)$/i.test(prev.v)) break;
      i--;
    }
    return tokens.slice(i, end).map(t => t.v).join('');
  }

  function qualify(scope, text) {
    if (!text) return;
    if (text.startsWith('\\')) return text.slice(1);
    const first = text.split('\\', 1)[0];
    const alias = scope.aliases.get(lower(first));
    if (alias) return alias + text.slice(first.length);
    return joinName(scope.space, text.replace(/^namespace\\/i, ''));
  }

  // PHP permits both use A\B, A\C as D; and use A\{B, C as D};
  function imports(tokens, start, scope) {
    const at = i => tokens[i]?.v;
    if (['(', 'const', 'function'].includes(at(start))) return;
    let i = start, prefix = '';
    while (i < tokens.length && i - start < 1024) {
      const item = readName(tokens, i);
      if (!item) break;
      i = item.end;
      if (at(i) === '\\' && at(i + 1) === '{') {
        prefix = item.text.replace(/^\\/, '');
        i += 2;
        continue;
      }
      const full = joinName(prefix, item.text);
      let name = short(full);
      if (at(i) === 'as' && tokens[i + 1]?.id) {
        name = at(i + 1);
        i += 2;
      }
      scope.aliases.set(lower(name), full);
      if (at(i) !== ',') break;
      i++;
    }
  }

  // Class-valued expressions only. Arbitrary fluent calls can return other types.
  function factory(tokens, start, assignment = false) {
    const at = i => tokens[i]?.v;
    const result = (name, end) => {
      if (!assignment || [undefined, ';', ',', ')'].includes(at(end))) return name;
    };
    if (at(start) === 'new') {
      const id = readName(tokens, start + 1);
      if (id) return result(id.text, at(id.end) === '(' ? tokens[id.end].mate + 1 : id.end);
    }
    if (at(start) === '(' && at(start + 1) === 'new') {
      return result(factory(tokens, start + 1, true), tokens[start].mate + 1);
    }
    const id = readName(tokens, start);
    if (!id) return;
    if (/^\\?(?:app|resolve)$/i.test(id.text) && at(id.end) === '(') {
      const target = readName(tokens, id.end + 1);
      if (target && at(target.end) === '::' && at(target.end + 1) === 'class') {
        return result(target.text, tokens[id.end].mate + 1);
      }
    }
    if (at(id.end) === '::' && /^(make|getCache|getInstance|instance)$/i.test(at(id.end + 1)) &&
        at(id.end + 2) === '(') return result(id.text, tokens[id.end + 2].mate + 1);
  }

  function receiverBefore(tokens, end) {
    if (tokens[end - 1]?.v !== ')') return nameBefore(tokens, end);
    const open = tokens[end - 1].mate;
    if (open < 0) return;
    if (tokens[open + 1]?.v === 'new') {
      if (tokens[open - 1]?.id && !['return', 'yield'].includes(tokens[open - 1].v)) return;
      return factory(tokens, open + 1, true);
    }
    if (tokens[open - 2]?.v === '::' && /^(make|getCache|getInstance|instance)$/i.test(tokens[open - 1].v)) {
      return nameBefore(tokens, open - 2);
    }
    return factory(tokens, open - 1);
  }

  // Laravel registers a list of pipe class names. Only link class constants
  // at the top level of the list; never guess the execution order of branches.
  function pipeline(tokens, ref, scope, calls) {
    const start = ref.index + 2;
    if (tokens[start]?.v !== '[') return;
    for (let i = start + 1; i < tokens[start].mate; i++) {
      if (tokens[i].mate > i) { i = tokens[i].mate; continue; }
      if (tokens[i].v !== 'class' || tokens[i - 1].v !== '::') continue;
      const type = qualify(scope, nameBefore(tokens, i - 1));
      if (type) calls.push({ from: ref.from, type, name: 'handle', line: tokens[i].line, kind: 'pipeline' });
    }
  }

  // Extract types while tokens are available. Keep only definitions and call
  // records between passes to bound memory across large repositories.
  function inspect(tokens, file, definitions) {
    const at = i => tokens[i]?.v;
    const classes = [], calls = [];
    file.php = { classes, calls };
    const references = new Map();
    file.refs = file.refs.filter(ref => {
      if (!ref.receiver) return true;
      references.set(ref.index, ref);
      return false;
    });
    const newScope = space => ({ space, aliases: new Map() });
    let scope = newScope(''), owner, method, variables = new Map();
    for (let i = 0; i < tokens.length; i++) {
      const value = at(i);
      if (owner && i > owner.end) owner = undefined;
      if (method && i > method.end) { method = undefined; variables = new Map(); }
      if (value === 'namespace' && at(i - 1) !== '->' && at(i + 1) !== '\\') {
        scope = newScope(readName(tokens, i + 1)?.text || '');
      } else if (value === 'use' && !owner) {
        imports(tokens, i + 1, scope);
      } else if (['class', 'trait', 'enum'].includes(value) && tokens[i + 1]?.id && at(i - 1) !== '::') {
        let j = i + 2;
        const parent = at(j) === 'extends' ? qualify(scope, readName(tokens, j + 1)?.text) : undefined;
        while (j - i < 96 && at(j) && !['{', ';'].includes(at(j))) j++;
        if (at(j) !== '{' || tokens[j].mate < 0) continue;
        owner = {
          name: joinName(scope.space, at(i + 1)), parent, end: tokens[j].mate,
          methods: new Map(), properties: new Map()
        };
        classes.push(owner);
      }
      const node = definitions.get(i);
      if (node) {
        if (owner) {
          node.qualifiedOwner = owner.name;
          unique(owner.methods, lower(node.name), node);
        }
        const endArgs = tokens[i + 1]?.mate;
        let brace = endArgs + 1;
        while (brace - endArgs < 40 && at(brace) && at(brace) !== '{') brace++;
        method = { end: tokens[brace]?.mate ?? i, endArgs, name: node.name };
        variables = new Map();
      }
      if (tokens[i].id && value.startsWith('$') && tokens[i - 1]?.id &&
          (/^[A-Z]/.test(at(i - 1)) || scope.aliases.has(lower(at(i - 1))))) {
        const type = qualify(scope, nameBefore(tokens, i));
        let promoted = false;
        if (method?.name === '__construct' && i < method.endArgs) {
          for (let j = i - 2; j >= 0 && i - j < 32 && ![',', '('].includes(at(j)); j--) {
            if (/^(private|public|protected|readonly)$/.test(at(j))) { promoted = true; break; }
          }
        }
        if (owner && (!method || promoted)) unique(owner.properties, value.slice(1), type);
        if (method || !owner) unique(variables, value.slice(1), type);
      }
      if (tokens[i].id && at(i + 1) === '=' && (value.startsWith('$') || at(i - 2) === '$this') &&
          !(method && i < method.endArgs)) {
        const rawType = factory(tokens, i + 2, true);
        const type = ['self', 'static'].includes(rawType) ? owner?.name : qualify(scope, rawType);
        const key = value.replace(/^\$/, '');
        if (owner && at(i - 2) === '$this') {
          if (type) unique(owner.properties, key, type);
        } else variables.set(key, type || null);
      }
      const ref = references.get(i);
      if (!ref) continue;
      if (ref.name === 'through' && at(i - 1) === '->') pipeline(tokens, ref, scope, calls);
      const route = ref.kind === 'route';
      const raw = route ? ref.receiver : receiverBefore(tokens, i - 1);
      if (!raw) continue;
      const base = raw.replace(/^\$/, '');
      const property = !route && at(i - 4) === '$this' && ['->', '?->'].includes(at(i - 3)) ? base : undefined;
      let type;
      if (['self', 'static', '$this'].includes(raw)) type = owner?.name;
      else if (raw === 'parent') type = owner?.parent;
      else if (ref.controllerString) type = raw.replace(/^\\/, '');
      else if (raw.startsWith('$') && variables.has(base)) type = variables.get(base);
      else type = qualify(scope, base);
      if (!type) continue;
      // Rootless string handlers use the framework's controller namespace.
      // Unannotated properties can only match a unique, similarly named class.
      const inferred = property || (raw.startsWith('$') && !variables.has(base));
      const shortName = inferred || (type === raw && !raw.includes('\\') && !scope.space && !scope.aliases.has(lower(raw)));
      calls.push({ ...ref, type, property, fallback: shortName && raw !== '$this' ? base : undefined });
    }
  }

  function connect(files, link, lex) {
    const classes = new Map(), byName = new Map(), controllers = new Map();
    for (const file of files) {
      for (const type of file.php?.classes || []) {
        const key = lower(type.name);
        unique(classes, key, type);
        unique(byName, short(key), type);
        const controller = key.split('http\\controllers\\');
        if (controller.length === 2) unique(controllers, controller[1], type);
      }
    }
    function inherited(type, table, key) {
      for (let depth = 0; type && depth < 64; depth++) {
        if (type[table].has(key)) return type[table].get(key);
        type = type.parent && classes.get(lower(type.parent));
      }
    }
    for (const file of files) {
      for (const ref of file.php?.calls || []) {
        const propertyType = ref.property && ref.from.qualifiedOwner ?
          inherited(classes.get(lower(ref.from.qualifiedOwner)), 'properties', ref.property) : undefined;
        if (propertyType === null) continue;
        const key = lower(propertyType || ref.type);
        let type = classes.get(key);
        if (!propertyType && !classes.has(key)) {
          if (ref.controllerString && controllers.has(key)) type = controllers.get(key);
          else if (ref.fallback) type = byName.get(lower(ref.fallback));
        }
        const node = inherited(type, 'methods', lower(ref.name));
        if (node) link(ref.from, node, ref.kind, ref.line);
      }
    }
    globalThis.branchTracePHPVersion?.(files, link, source => lex(source, 'php'));
  }

  const analyze = BranchTrace.script({
    inspect,
    syntax: 'php',
    router: (receiver, operator) =>
      (operator === '::' && receiver.toLowerCase() === 'route') ||
      (operator === '->' && /^\$(router|app)$/i.test(receiver)),
    // Follow literal Laravel groups in source order. The closing parenthesis of
    // group(...) bounds the inherited prefix and controller, including nesting.
    routeInfo(tokens) {
      const routes = new Map(), groups = [];
      const at = i => tokens[i]?.v;
      const join = (prefix, token) => {
        if (prefix == null || token?.literal == null || (token.v === '"' && token.literal.includes('$'))) return null;
        const path = (prefix + '/' + token.literal).replace(/\/+/g, '/').replace(/\/$/, '') || '/';
        return path.length <= 500 ? path : null;
      };
      function controllerName(end) {
        if (at(end - 1) === 'class' && at(end - 2) === '::') return nameBefore(tokens, end - 2);
      }
      for (let i = 0; i < tokens.length; i++) {
        const lumen = at(i + 1) === '->' && /^\$(router|app)$/i.test(at(i));
        if (!lumen && (at(i + 1) !== '::' || at(i).toLowerCase() !== 'route')) continue;
        while (groups.length && i > groups[groups.length - 1].end) groups.pop();
        const parent = groups[groups.length - 1];
        let prefix = parent ? parent.prefix : '', controller = parent?.controller;
        let namespace = parent?.namespace || '';
        let method = i + 2;
        for (let depth = 0; depth < 24 && at(method + 1) === '('; depth++) {
          const name = at(method).toLowerCase();
          const end = tokens[method + 1].mate;
          if (end <= method) break;
          const stop = at(end - 1) === ',' ? end - 1 : end;
          const arg = method + 2;
          if (name === 'prefix') {
            prefix = stop === arg + 1 ? join(prefix, tokens[arg]) : null;
          } else if (name === 'namespace' && tokens[arg]?.literal) {
            namespace = joinName(namespace, unescape(tokens[arg].literal));
          } else if (name === 'controller') {
            controller = controllerName(stop);
          } else if (name === 'group') {
            let body = arg;
            if (at(arg) === '[' && tokens[arg].mate > arg) {
              const close = tokens[arg].mate;
              for (let j = arg + 1; j < close; j++) {
                if (tokens[j].mate > j) { j = tokens[j].mate; continue; }
                if (at(j + 1) !== '=>') continue;
                if (tokens[j].literal === 'prefix') {
                  prefix = [',', ']'].includes(at(j + 3)) ? join(prefix, tokens[j + 2]) : null;
                } else if (tokens[j].literal === 'namespace' && tokens[j + 2]?.literal) {
                  namespace = joinName(namespace, unescape(tokens[j + 2].literal));
                } else if (tokens[j].literal === 'controller') {
                  controller = controllerName(j + 5);
                }
              }
              body = close + 2;
            }
            if (at(body) === 'static') body++;
            if (['function', 'fn'].includes(at(body))) groups.push({ end, prefix, controller, namespace });
            break;
          } else if (!['middleware', 'name', 'domain', 'where', 'namespace'].includes(name)) {
            if (parent || method > i + 2 || lumen) {
              const path = join(prefix, tokens[arg]);
              routes.set(method, path == null ? null : { path, controller, namespace });
            }
            break;
          }
          if (at(end + 1) !== '->') break;
          method = end + 2;
        }
      }
      return routes;
    },
    handler(tokens, last, info) {
      const token = tokens[last];
      const stringHandler = literal => {
        const [controller, name] = unescape(literal).split('@');
        return { receiver: joinName(info?.namespace, controller), name, controllerString: true };
      };
      if (token.v === ']') {
        const action = last - (tokens[last - 1].v === ',' ? 2 : 1);
        if (token.mate >= 0 && tokens[action]?.literal && tokens[action - 2]?.v === 'class') {
          return { receiver: nameBefore(tokens, action - 3), name: tokens[action].literal };
        }
        for (let i = token.mate + 1; i < last && i < token.mate + 128; i++) {
          if (tokens[i].literal === 'uses' && tokens[i + 2]?.literal?.includes('@')) {
            return stringHandler(tokens[i + 2].literal);
          }
        }
      } else if (token.literal?.includes('@')) {
        return stringHandler(token.literal);
      } else if (info?.controller && token.literal) {
        return { receiver: info.controller, name: token.literal };
      } else if (token.v === 'class' && tokens[last - 1].v === '::') {
        return { receiver: nameBefore(tokens, last - 1), name: '__invoke' };
      }
    }
  });

  BranchTrace.register({
    id: 'php',
    name: 'PHP / Laravel',
    extensions: ['php', 'phtml', 'inc'],
    caseInsensitive: true,
    analyze,
    connect
  });
})();
