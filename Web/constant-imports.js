// Static import bindings for constant lookups. Never execute module loaders.
// A null entry means that the file contains conflicting bindings for a name.
globalThis.constantImports = function (file, tokens) {
  'use strict';
  const aliases = new Map(), lang = file.plugin.id, ignored = new Set();
  const at = i => tokens[i]?.v;
  let namespace = '', defaultName = '';
  function add(local, spec, name = '') {
    if (!local || !spec) return;
    const prior = aliases.get(local);
    if (!aliases.has(local)) aliases.set(local, { spec, name });
    else if (prior && (prior.spec !== spec || prior.name !== name)) aliases.set(local, null);
  }
  function qualified(i, separator = '.') {
    const parts = [];
    if (tokens[i]?.id) parts.push(at(i++));
    while (parts.length && at(i) === separator && tokens[i + 1]?.id) {
      parts.push(at(i + 1));
      i += 2;
    }
    return { parts, end: i };
  }

  function php(i) {
    let prefix = '';
    const kind = at(i) === 'const' || at(i) === 'function' ? at(i++) : '';
    while (i < tokens.length) {
      const item = kind || (at(i) === 'const' || at(i) === 'function' ? at(i++) : '');
      if (at(i) === '\\') i++;
      const { parts, end } = qualified(i, '\\');
      if (!parts.length) break;
      i = end;
      if (at(i) === '\\' && at(i + 1) === '{') {
        prefix = parts.join('\\');
        i += 2;
        continue;
      }
      if (prefix) parts.unshift(prefix);
      let local = parts[parts.length - 1];
      if (at(i) === 'as' && tokens[i + 1]?.id) {
        local = at(i + 1);
        i += 2;
      }
      const name = item === 'const' ? parts.pop() : '';
      if (item !== 'function') add(local, parts.join('\\'), name);
      if (at(i) !== ',') break;
      i++;
    }
    return i - 1;
  }

  function python(i) {
    let spec = '';
    if (at(i) === 'from') {
      const start = ++i;
      while (at(i) === '.') i++;
      spec = '.'.repeat(i - start);
      if (at(i) !== 'import') {
        const mod = qualified(i);
        spec += mod.parts.join('.');
        i = mod.end;
      }
      if (!spec || at(i) !== 'import') return start - 1;
    }
    i++;
    if (at(i) === '(') i++;
    while (i < tokens.length) {
      const { parts, end } = qualified(i);
      if (!parts.length) break;
      i = end;
      const name = parts.join('.'), alias = at(i) === 'as' && tokens[i + 1]?.id;
      const local = alias ? at(++i) : parts[0];
      if (alias) i++;
      if (!spec) add(local, alias ? name : parts[0]);
      else if (spec.endsWith('.') && !/^[A-Z_][A-Z0-9_]*$/.test(name)) add(local, spec + name);
      else add(local, spec, name);
      if (at(i) !== ',') break;
      i++;
      if (at(i) === '\\') i++;
    }
    return i - 1;
  }

  function named(open, spec, separator) {
    const end = tokens[open].mate;
    for (let i = open + 1; i < end; i++) {
      if (at(i) === 'type' && tokens[i + 1]?.id && at(i + 1) !== 'as') i++;
      else if (tokens[i].id) {
        const name = at(i);
        if (at(i + 1) === separator && tokens[i + 2]?.id) i += 2;
        if ([',', '}'].includes(at(i + 1))) add(at(i), spec, name);
      }
      while (i < end && at(i) !== ',') i = tokens[i].mate > i ? tokens[i].mate : i + 1;
    }
  }

  function javascript(i) {
    if (at(i) === 'import') {
      let j = i + 1, local, group, open;
      if (at(j) === 'type' && at(j + 1) !== 'from') return;
      if (tokens[j]?.id) {
        local = at(j++);
        if (at(j) === ',') j++;
      }
      if (at(j) === '*' && at(j + 1) === 'as') {
        group = at(j + 2);
        j += 3;
      } else if (at(j) === '{' && tokens[j].mate > j) {
        open = j;
        j = tokens[j].mate + 1;
      }
      if (at(j) !== 'from' || !tokens[j + 1]?.literal) return;
      const spec = tokens[j + 1].literal;
      for (let k = i; k <= j + 1; k++) ignored.add(k);
      add(local, spec, 'default');
      add(group, spec);
      if (open) named(open, spec, 'as');
    } else if (at(i) === 'require' && at(i - 1) === '=' && at(i + 1) === '(' && at(i + 3) === ')') {
      const spec = tokens[i + 2]?.literal;
      const lhs = at(i - 2) === '}' ? tokens[i - 2].mate : i - 2;
      if (!spec || spec.includes('${') || !['const', 'let', 'var'].includes(at(lhs - 1))) return;
      if (at(lhs) === '{') {
        for (let k = lhs; k < i; k++) ignored.add(k);
        named(lhs, spec, ':');
      }
      else if (tokens[lhs]?.id) add(at(lhs), spec, at(i + 4) === '.' ? at(i + 5) : '');
    }
  }

  for (let i = 0; i < tokens.length; i++) {
    const word = at(i);
    if (lang === 'php') {
      if (word === 'namespace' && at(i + 1) !== '\\') {
        const ns = qualified(i + 1, '\\');
        namespace = ns.parts.join('\\');
        i = ns.end; // Enter a namespace block, but skip class and function bodies.
      } else if (word === 'use' && at(i + 1) !== '(') {
        const end = php(i + 1);
        for (; i < end; i++) ignored.add(i);
        ignored.add(i);
      }
      else if (word === '{' && tokens[i].mate > i) i = tokens[i].mate;
    } else if (lang === 'java') {
      if (word === 'package' || word === 'import') {
        const member = at(i + 1) === 'static';
        const { parts, end } = qualified(i + (member ? 2 : 1));
        if (at(end) !== ';') continue; // Ignore wildcard imports.
        if (word === 'package') namespace = parts.join('.');
        else {
          const local = parts[parts.length - 1];
          const name = member ? parts.pop() : '';
          add(local, parts.join('.'), name);
        }
        i = end;
      } else if (word === '{') break;
    } else if (lang === 'go') {
      if (word === 'package') namespace = at(++i) || '';
      else if (word === 'import') {
        const group = at(i + 1) === '(';
        const end = group ? tokens[i + 1].mate : i + (tokens[i + 1]?.literal ? 2 : 3);
        for (let j = i + (group ? 2 : 1); j < end; j++) {
          const spec = tokens[j]?.literal, local = at(j - 1);
          if (!spec || local === '_' || local === '.') continue;
          add(tokens[j - 1]?.id && local !== 'import' ? local : spec.split('/').pop(), spec);
        }
        if (end > i) i = end - 1;
      } else if (['func', 'type', 'var', 'const'].includes(word)) break;
    } else if (lang === 'python') {
      if (word === 'import' || word === 'from') {
        const end = python(i);
        for (; i < end; i++) ignored.add(i);
        ignored.add(i);
      }
    } else if (word === 'import' || word === 'require') javascript(i);
    else if (word === 'export' && at(i+1) === 'default' && tokens[i+2]?.id &&
        (!tokens[i+3] || at(i+3) === ';' || tokens[i+3].line > tokens[i+2].line)) defaultName = at(i+2);
  }
  return { namespace, aliases, ignored, defaultName };
};
