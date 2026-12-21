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

  // The worker uses this to parse base symbols. The UI reconstructs base text
  // lazily, only when the user inspects the variables in a changed method.
  globalThis.branchTraceReverse = reverse;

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
      hit = { patch: file.patch, content: file.content, base: reverse(file) };
      cache.set(file, hit);
    }
    const base = hit.base;
    if (!base) return finish('unknown');
    if (node.kind === 'route') return finish('unknown');
    const span = node.kind === 'file' ? [1, base.old.length] : node.baseRange;
    if (!span) return finish('unknown');
    if (!span.length) return finish('added');
    const oldLimits = {};
    const old = branchTraceVariableSyntax.parse({ ...node, line: span[0], endLine: span[1] },
      { path: file.path, content: base.old.join('\n') }, oldLimits);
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
