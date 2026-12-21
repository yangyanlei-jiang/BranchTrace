// Compare symbol identities and variable occurrences against the actual base
// text. A hunk containing only insertions can still modify an existing method.
(() => {
  'use strict';
  const cache = new WeakMap();

  function reverse(file) {
    if (!file.patch || typeof file.content !== 'string' || file.patch.length > 1048576) return;
    const current = file.content.split(/\r?\n/), patch = file.patch.split(/\r?\n/);
    if (current[current.length - 1] === '') current.pop();
    const old = [], removed = new Set(), inserted = new Set();
    let pos = 0, hunks = 0;
    for (let i = 0; i < patch.length; i++) {
      if (!patch[i].startsWith('@@ ')) continue;
      const match = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(patch[i]);
      if (!match) return;
      let before = Number(match[2] ?? 1), after = Number(match[4] ?? 1);
      const start = Number(match[3]) - (after ? 1 : 0);
      if (start < pos || start > current.length) return;
      while (pos < start) old.push(current[pos++]);
      if (old.length !== Number(match[1]) - (before ? 1 : 0)) return;
      hunks++;
      while (before || after) {
        const row = patch[++i];
        if (!row) return;
        if (row[0] === '\\') continue;
        if (![' ', '+', '-'].includes(row[0])) return;
        const code = row.slice(1);
        if (row[0] !== '-') {
          if (!after || current[pos] !== code) return;
          pos++;
          after--;
          if (row[0] === '+') inserted.add(pos);
        }
        if (row[0] !== '+') {
          if (!before) return;
          old.push(code);
          before--;
          if (row[0] === '-') removed.add(old.length);
        }
      }
    }
    if (!hunks || (Number.isInteger(file.additions) && inserted.size !== file.additions) ||
        (Number.isInteger(file.deletions) && removed.size !== file.deletions)) return;
    while (pos < current.length) old.push(current[pos++]);
    return { old, removed, inserted };
  }

  const key = (php, owner, name) => {
    const text = (owner || '') + '#' + name;
    return php ? text.toLowerCase() : text;
  };

  function previous(file) {
    const diff = reverse(file);
    if (!diff) return;
    const php = /\.(php|phtml|inc)$/i.test(file.path);
    const limits = {}, methods = new Map(), classes = [];
    const t = branchTraceVariableSyntax.tokenize(diff.old, 1, php, limits);
    const at = i => t[i]?.v;
    for (let i = 0; i < t.length; i++) {
      while (classes.length && i > classes[classes.length - 1].end) classes.pop();
      const name = at(i);
      if (['class', 'enum', 'trait'].includes(name) && at(i - 1) !== '::') {
        let j = i + 2;
        while (j < t.length && j - i < 80 && !['{', ';'].includes(at(j))) j++;
        if (at(j) === '{') classes.push({ name: at(i + 1), end: t[j].mate });
      }
      if (!/^[\w$\u0080-\uffff]/.test(name)) continue;
      if (php && at(i - 1) !== 'function' && !(at(i - 1) === '&' && at(i - 2) === 'function')) continue;
      let j = i + 1;
      const assigned = !php && ['=', ':'].includes(at(j));
      if (assigned) {
        j++;
        if (at(j) === 'async') j++;
        if (at(j) === 'function') j++;
      }
      if (at(j) === '<') {
        while (j < t.length && j - i < 40 && at(j) !== '>') j++;
        j++;
      }
      if (at(j) === '(' && t[j].mate > j) j = t[j].mate + 1;
      else if (assigned && at(j + 1) === '=>') j++;
      else continue;
      if (at(j) === ':') {
        for (let k = 0; k < 40 && j < t.length && !['{', '=>', ';', '='].includes(at(j)); k++) j++;
      }
      const arrow = assigned && at(j) === '=>';
      if (arrow) j++;
      let end;
      if (at(j) === '{') end = t[j].mate;
      else if (arrow) {
        end = j;
        while (end + 1 < t.length && end - j < 256) {
          if (t[end].mate > end) end = t[end].mate;
          if (!t[end + 1] || t[end + 1].line !== t[end].line || [',', ';', '}'].includes(at(end + 1))) break;
          end++;
        }
      }
      if (!t[end] || end <= i) continue;
      const id = key(php, classes[classes.length - 1]?.name, name);
      methods.set(id, methods.has(id) ? null : { line: t[i].line, endLine: t[end].line, name });
    }
    return {
      php, methods, removed: diff.removed, inserted: diff.inserted, partial: !!limits.truncated,
      file: { path: file.oldPath || file.path, content: diff.old.join('\n') }
    };
  }

  function occurrences(context, edited) {
    const names = new Set();
    if (context) for (const [i, name] of context.vars) if (edited.has(context.t[i].line)) names.add(name);
    return names;
  }

  globalThis.changeSummary = (node, file) => {
    if (!node || !file) return { status: 'unknown', variables: [] };
    const limits = {};
    const now = branchTraceVariableSyntax.parse(node, file, limits);
    const finish = status => ({
      status, variables: (now?.names || []).map(v => ({ ...v, status: status === 'deleted' ? 'unknown' : status }))
    });
    if (!node.changed) return finish('unchanged');
    if (file.status === 'D') return finish('deleted');
    if (['A', '?'].includes(file.status)) return finish('added');
    let hit = cache.get(file);
    if (!hit || hit.patch !== file.patch || hit.content !== file.content) {
      hit = { patch: file.patch, content: file.content, base: previous(file) };
      cache.set(file, hit);
    }
    const base = hit.base;
    if (!base) return finish('unknown');
    const whole = node.kind === 'file';
    if (node.kind === 'route') return finish('unknown');
    const prior = whole ? { line: 1, endLine: undefined } : base.methods.get(key(base.php, node.owner, node.name));
    if (!prior) {
      if (base.partial || prior === null || !base.inserted.has(node.line)) return finish('unknown');
      // Git can reuse braces or lines from an existing method when a helper
      // is extracted. The inserted PHP declaration is the relevant evidence.
      if (base.php && now) return finish('added');
      if (node.endLine - node.line >= base.inserted.size || !(node.endLine >= node.line)) return finish('unknown');
      for (let i = node.line; i <= node.endLine; i++) if (!base.inserted.has(i)) return finish('unknown');
      return finish('added');
    }
    const oldLimits = {};
    const old = branchTraceVariableSyntax.parse({ ...node, ...prior }, base.file, oldLimits);
    const existing = new Set(old?.names.map(v => v.name));
    const addedLines = occurrences(now, base.inserted);
    const removedLines = occurrences(old, base.removed);
    const priority = { modified: 0, added: 1, unknown: 2, unchanged: 3 };
    const variables = (now?.names || []).map(v => {
      let status = 'unknown';
      if (old && !oldLimits.truncated && !limits.truncated) {
        if (!existing.has(v.name)) status = addedLines.has(v.name) ? 'added' : 'unknown';
        else status = addedLines.has(v.name) || removedLines.has(v.name) ? 'modified' : 'unchanged';
      }
      return { ...v, status };
    });
    variables.sort((a, b) => priority[a.status] - priority[b.status]);
    return { status: 'modified', variables };
  };
})();
