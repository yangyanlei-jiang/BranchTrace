// Input is the worker's comment-free token stream. Never evaluate initializers.
globalThis.constantDeclarations = function (file, tokens, define) {
  'use strict';
  const lang = file.plugin.id, t = tokens, at = i => t[i]?.v;
  const js = ['javascript', 'typescript', 'vue'].includes(lang);
  const upper = name => /^_*[A-Z][A-Z0-9_]*$/.test(name);
  const after = i => t[i].mate > i ? t[i].mate + 1 : i + 1;
  const methods = file.symbols.filter(node => node.kind !== 'route');
  const scopes = [];
  let cursor = 0;

  // Declarations are visited in order, including inside nested functions.
  function localAt(i) {
    const line = t[i].line;
    while (cursor < methods.length && methods[cursor].line <= line) scopes.push(methods[cursor++]);
    while (scopes.length && scopes[scopes.length - 1].endLine < line) scopes.pop();
    return scopes[scopes.length - 1];
  }

  // Return an exclusive bound. A comma inside a call, list, or object literal
  // is never a declaration separator. Respect automatic line termination.
  function stop(start, limit, comma = true) {
    let i = start;
    while (i < limit) {
      const v = at(i), prev = at(i - 1);
      if ([';', ')', '}', ']'].includes(v) || (comma && v === ',')) break;
      if (i > start && t[i].line > (t[i - 1].endLine || t[i - 1].line)) {
        if (lang === 'python' && prev !== '\\') break;
        if ((js || lang === 'go') && !['=', '+', '-', '*', '/', '%', '|', '&', '^', '?', ':', '.', ',', '<', '>'].includes(prev)
            && !(js && ['.', '?.', '(', '[', '+', '-', '?', ':'].includes(v))) break;
      }
      i = after(i);
    }
    return i;
  }

  if (lang === 'python') {
    const lines = file.source.split('\n'), classes = [];
    for (let start = 0; start < t.length;) {
      const indent = lines[t[start].line - 1].match(/^[ \t]*/)[0].replace(/\t/g, '        ').length;
      while (classes.length && classes[classes.length - 1].indent >= indent) classes.pop();
      let i = start;
      const finish = stop(i, t.length, false);
      start = finish + (finish === i || at(finish) === ';' ? 1 : 0);
      if (at(i) === 'class' && t[i + 1]?.id) {
        classes.push({ name: at(i + 1), indent });
        while (i < finish && at(i) !== ':') i = after(i);
        i++;
      }
      if (i >= finish || !t[i].id || ![':', '='].includes(at(i + 1))) continue;
      let eq = i + 1, final = false;
      if (at(eq) === ':') {
        while (eq < finish && at(eq) !== '=') {
          if (at(eq) === 'Final') final = true;
          eq = after(eq);
        }
      }
      const local = localAt(i);
      if (eq + 1 >= finish || at(eq + 1) === '=' || (!final && (local || !upper(at(i))))) continue;
      const owner = local ? '' : classes[classes.length - 1]?.name || '';
      define({ name: at(i), owner, index: i, end: finish - 1, local });
    }
    return;
  }

  function goSpec(i, limit, local) {
    const finish = stop(i, limit, false);
    const names = [];
    while (i < finish && t[i].id) {
      names.push(i++);
      if (at(i) !== ',') break;
      i++;
    }
    while (i < finish && at(i) !== '=') i++;
    for (const index of names) {
      const start = ++i;
      i = stop(start, finish);
      // Omitted expressions in a group inherit the preceding spec (iota).
      if (at(index) !== '_') define({ name: at(index), owner: '', index, end: start < finish ? i - 1 : index,
        valueIndex: names.length > 1 && start < finish ? start : index, local });
    }
    return finish;
  }

  function assignments(index, eq, owner, local, inBlock) {
    while (t[index]?.id && at(eq) === '=') {
      const start = eq + 1, finish = stop(start, t.length);
      if (start >= finish) return;
      const name = at(index);
      let callable = false;
      if (js) {
        let j = start + (at(start) === 'async' ? 1 : 0);
        callable = ['function', 'class', 'require'].includes(at(j)) || (!upper(name) && at(j) === 'new');
        // Skip arrow declarations but still accept constants initialized by
        // calls with callbacks such as items.map(x => x.id).
        for (; j < finish && !callable; j = after(j)) {
          callable = at(j) === '=>' || (!upper(name) && at(j) === '(' && t[j - 1]?.id);
        }
      }
      if (!callable && (!js || !inBlock || upper(name))) {
        define({ name, owner, index, end: finish - 1, local });
      }
      if (at(finish) !== ',') return;
      index = finish + 1;
      eq = index + 1;
    }
  }

  const classes = [], braces = [];
  let isStatic = false, isFinal = false, parens = 0;
  for (let i = 0; i < t.length; i++) {
    const v = at(i);
    if (v === '(') parens++;
    if (v === ')') parens--;
    if (v === '{') braces.push(i);
    if (v === '}') braces.pop();
    if (!t[i].id) {
      if ([';', '{', '}'].includes(v)) isStatic = isFinal = false;
      continue;
    }
    if (lang === 'go') {
      if (v !== 'const') continue;
      const local = braces.length ? localAt(i) : undefined;
      const open = i + 1, end = t[open]?.mate;
      if (at(open) === '(' && end > open) {
        for (let j = open + 1; j < end;) {
          const stopAt = goSpec(j, end, local);
          j = stopAt + (stopAt === j || at(stopAt) === ';' ? 1 : 0);
        }
        i = end;
      } else if (t[open]?.id) i = goSpec(open, t.length, local) - 1;
      continue;
    }
    if (js) {
      if (v !== 'const' || !t[i + 1]?.id || ['as', '.'].includes(at(i - 1))) continue;
      let eq = i + 2;
      if (at(eq) === ':') {
        while (eq < t.length && eq - i < 128 && !['=', ';', '}'].includes(at(eq))) eq = after(eq);
      }
      assignments(i + 1, eq, '', braces.length ? localAt(i) : undefined, braces.length > 0);
      continue;
    }
    const word = lang === 'php' ? v.toLowerCase() : v;
    while (classes.length && classes[classes.length - 1].end < i) classes.pop();
    if (['class', 'trait', 'interface', 'enum', 'record'].includes(word) && t[i + 1]?.id && at(i - 1) !== '::') {
      let open = i + 2;
      while (open < t.length && open - i < 256 && !['{', ';'].includes(at(open))) open = after(open);
      if (at(open) === '{' && t[open].mate > open) classes.push({ name: at(i + 1), word, open, end: t[open].mate });
      continue;
    }
    const cls = classes[classes.length - 1], direct = cls && braces[braces.length - 1] === cls.open;
    if (lang === 'java') {
      if (word === 'static') isStatic = true;
      if (word === 'final') isFinal = true;
      if (direct && !parens && (isStatic && isFinal || cls.word === 'interface') && at(i + 1) === '=' && at(i + 2) !== '=') {
        if (at(i - 1) !== ',') assignments(i, i + 1, cls.name);
        isStatic = isFinal = false;
      }
    } else if (lang === 'php') {
      if (word === 'const' && at(i - 1) !== 'use') {
        let eq = i + 2;
        while (eq < t.length && eq - i < 128 && !['=', ';', '{', '}'].includes(at(eq))) eq++;
        if (at(eq) === '=') assignments(eq - 1, eq, cls?.name || '');
      } else if (direct && cls.word === 'enum' && word === 'case' && t[i + 1]?.id) {
        const index = i + 1;
        if (at(i + 2) === '=') assignments(index, i + 2, cls.name);
        else if (at(i + 2) === ';') define({ name: at(index), owner: cls.name, index, end: index });
      } else if (word === 'define' && at(i + 1) === '(' && at(i + 3) === ',' &&
                 !['::', '->', '?->'].includes(at(i - 1))) {
        const name = t[i + 2]?.literal, end = stop(i + 4, t[i + 1].mate) - 1;
        if (name && !name.includes('$') && end >= i + 4) define({ name, owner: '', index: i + 2, end, global: true });
      }
    }
  }
};
