// Constant identities are scoped to the declaring file, class and method.
// Both the worker and the view load this module. No source text is evaluated.
(() => {
  'use strict';
  const dir = path => path.slice(0, Math.max(0, path.lastIndexOf('/')));
  const add = (index, name, value) => {
    if (!index.has(name)) index.set(name, value);
    else if (index.get(name) !== value) index.set(name, null);
  };
  const member = (owner, name) => (owner || '') + '#' + name;
  const separator = file => file.syntax === 'php' ? '::' : '.';

  function scan(file, tokens, makeNode) {
    const declarations = [];
    const bindings = constantImports(file, tokens);
    constantDeclarations(file, tokens, item => {
      const { name, owner, local, index, end } = item;
      if (!name || !tokens[index] || !tokens[end]) return;
      const line = tokens[index].line;
      const endLine = tokens[end].endLine || tokens[end].line;
      const label = owner ? owner + separator(file) + name : name;
      const key = JSON.stringify([file.path, owner || '', local?.owner, local?.name, local?.arity, name]);
      const node = local || makeNode(file, name, 'constant', line, endLine, 'const' + declarations.length);
      if (owner && !local) node.owner = owner;
      declarations.push({ ...item, node, key, label, line, endLine });
    });
    // Diff lines can contain several declarations. Retain small initializer
    // signatures only for ambiguous rows, not a second copy of every file.
    const rows = new Set(file.symbols.map(n => n.line)), shared = new Set();
    for (const d of declarations) {
      if (rows.has(d.line) || d.local) shared.add(d.line);
      rows.add(d.line);
    }
    for (const d of declarations) if (shared.has(d.line) && d.end - d.index < 256) {
      d.value = JSON.stringify(tokens.slice(d.valueIndex ?? d.index, d.end + 1).map(t=>[t.v, t.literal]));
    }
    file.bindings = bindings;
    file.declarations = declarations;
    for (const d of declarations) if (!d.local) file.symbols.push(d.node);
  }

  function connect(project, link, lex) {
    const files = [...project.paths.values()].filter(f => f.bindings);
    const global = new Map(), packages = new Map(), modules = new Map(), names = new Set();
    const qualified = (file, owner) => [file.bindings.namespace, owner].filter(Boolean).join(file.syntax === 'php' ? '\\' : '.');
    const record = (node, entry) => {
      const list = node.constants ||= [];
      const prior = list[list.length - 1];
      if (prior?.line !== entry.line || prior.key !== entry.key || prior.definition !== entry.definition) list.push(entry);
    };
    for (const file of files) {
      const lang = file.syntax;
      file.localConstants = new Map();
      if (lang === 'python') {
        const path = file.path.slice(0, -3).replace(/\/__init__$/, '').replace(/\//g, '.');
        add(modules, path, file);
        for (let i = path.indexOf('.'); i >= 0; i = path.indexOf('.', i + 1)) add(modules, path.slice(i + 1), file);
      }
      for (const d of file.declarations) {
        const { owner, local, node, name, line, endLine } = d;
        names.add(name);
        let changed = node.changed && !d.sameValue;
        if (changed && local && file.inserted) {
          changed = false;
          for (let l = line; l <= endLine && !changed; l++) changed = file.inserted.has(l);
        }
        d.status = file.status === 'D' ? 'deleted' : !changed ? 'unchanged' :
          ['A','?'].includes(file.status) || file.oldDeclarations && !file.oldDeclarations.has(d.key) ? 'added' : 'modified';
        record(node, { key:d.key, name:d.label, line, definition:true, status:d.status, changed });
        add(file.localConstants, member(local?.id || owner, name), d);
        if (local) continue;
        if (lang === 'php' || lang === 'java') add(global, lang + ':' + member(d.global ? '' : qualified(file, owner), name), d);
        if (lang === 'go') add(packages, member(dir(file.path), name), d);
      }
    }
    if (!names.size) return;

    function resolve(file, from, receiver, name) {
      const { aliases, namespace } = file.bindings, lang = file.syntax;
      const local = file.localConstants;
      const binding = aliases.get(receiver || name);
      if (binding === null) return;
      if (!receiver) {
        const key = member(from.id, name);
        if (local.has(key)) return local.get(key);
        const own = member(from.owner, name);
        if (lang !== 'php' && local.has(own)) return local.get(own);
        if (local.has(member('', name))) return local.get(member('', name));
      } else if (['self','static','this','cls'].includes(receiver)) {
        return local.get(member(from.owner, name));
      } else if (local.has(member(receiver, name))) return local.get(member(receiver, name));
      if (lang === 'php' || lang === 'java') {
        const type = binding?.spec || qualified(file, receiver);
        const key = lang + ':' + member(type, binding?.name || name);
        if (global.has(key)) return global.get(key);
        if (lang === 'php' && !receiver && !binding && namespace) return global.get('php:#' + name);
      } else if (lang === 'go') {
        if (!receiver) return packages.get(member(dir(file.path),name));
        if (!binding) return;
        let path = binding.spec;
        while (path) {
          const key = member(path, name);
          if (packages.has(key)) return packages.get(key);
          if (!path.includes('/')) return;
          path = path.slice(path.indexOf('/') + 1);
        }
      } else if (lang === 'python' && binding) {
        let spec = binding.spec;
        const dots = spec.match(/^\.+/)?.[0].length || 0;
        if (dots) spec = [...file.path.split('/').slice(0,-dots),spec.slice(dots)].filter(Boolean).join('.');
        const target = modules.get(spec);
        if (receiver && binding.name) {
          return target?.localConstants.get(member(binding.name,name)) ||
            modules.get(spec + '.' + binding.name)?.localConstants.get(member('',name));
        }
        return target?.localConstants.get(member('',binding.name || name));
      } else if (lang === 'js' && binding) {
        const target = file.imports.get(receiver || name)?.target;
        if (binding.name === 'default' && target?.bindings?.defaultName) {
          return target.localConstants?.get(member('',target.bindings.defaultName));
        }
        if (receiver && binding.name && binding.name !== 'default') return;
        return target?.localConstants?.get(member('',binding.name || name));
      }
    }

    // Resolve against declarations after all files have been scanned. Discard
    // token lists between files instead of retaining a repository-wide AST.
    for (const file of files) {
      if (!file.declarations.length && !file.bindings.aliases.size &&
          file.syntax !== 'go' && file.syntax !== 'php' && file.syntax !== 'java') continue;
      const t = lex(file.source, file.syntax);
      if (!t) continue;
      const at = i => t[i]?.v, stack = [], defs = new Map(file.declarations.map(d=>[d.index,d]));
      const ranges = file.declarations.filter(d => !d.local);
      const shadow = new Map(), parent = new Map(), lang = file.syntax;
      const methods = file.symbols.filter(n => n.kind !== 'constant');
      const active = [];
      // Bind parameters and ordinary locals before resolving reads. Never
      // redirect a shadowed name to an imported or package-level constant.
      function hide(node, name) {
        if (!shadow.has(node)) shadow.set(node, new Set());
        shadow.get(node).add(name);
      }
      if (lang !== 'php') {
        let next = 0;
        const seen = new Set();
        for (let i = 0; i < t.length; i++) {
          const { v, line, id } = t[i];
          if (!id) continue;
          while (next < methods.length && methods[next].line <= line) {
            const child = methods[next++];
            while (active.length && active[active.length-1].endLine < child.line) active.pop();
            const outer = active[active.length-1];
            if (outer && outer.endLine >= child.endLine && outer.line < child.line) parent.set(child, outer);
            active.push(child);
          }
          while (active.length && active[active.length-1].endLine < line) active.pop();
          const node = active[active.length-1];
          if (!node) continue;
          if (v === node.name && !seen.has(node)) {
            seen.add(node);
            let open = i + 1;
            if (at(open) === '=') open++;
            if (at(open) === 'async') open++;
            if (at(open + 1) === '=>') hide(node, at(open));
            if (at(open) === '(' && t[open].mate > open) {
              const end = t[open].mate;
              let first = true;
              for (let j = open + 1; j < end; j++) {
                if (t[j].mate > j) { j = t[j].mate; continue; }
                if (at(j) === ',') { first = true; continue; }
                if (t[j].id && (lang === 'java' ? [',', ')'].includes(at(j+1)) : first)) {
                  hide(node, at(j));
                  first = false;
                }
              }
            }
          }
          if (defs.has(i) || (!names.has(v) && !file.bindings.aliases.has(v))) continue;
          const prev = at(i-1);
          if (['let','var','const'].includes(prev) ||
              lang === 'python' && at(i+1) === '=' && at(i+2) !== '=' && (!prev || t[i-1].line < line || prev === ';') ||
              lang === 'go' && at(i+1) === ':' && at(i+2) === '=' ||
              lang === 'java' && t[i-1]?.id && !['return','throw','case','yield'].includes(prev) && ['=',';'].includes(at(i+1))) hide(node, v);
        }
      }
      let cursor = 0, range = 0;
      for (let i = 0; i < t.length; i++) {
        const { line, v, id } = t[i];
        if (!id || defs.has(i) || (!names.has(v) && !file.bindings.aliases.has(v)) || at(i+1) === '(' || file.bindings.ignored.has(i)) continue;
        if (['.', '::', '->', '?->', '?.', '\\'].includes(at(i+1)) &&
            !(lang === 'php' && at(i-1) === '::') && !(lang === 'js' && (!file.bindings.aliases.has(v) || file.bindings.aliases.get(v)?.name))) continue;
        if (lang === 'js' && at(i+1) === ':' && ['{', ','].includes(at(i-1))) continue;
        if (['class','import','use','as','namespace','package','function','def','func','let','var','const'].includes(at(i-1))) continue;
        while (cursor < methods.length && methods[cursor].line <= line) stack.push(methods[cursor++]);
        while (stack.length && stack[stack.length-1].endLine < line) stack.pop();
        while (range < ranges.length && ranges[range].end < i) range++;
        const span = ranges[range], method = stack[stack.length-1];
        const from = span && span.index <= i && (!method || method.line <= span.line) ? span.node : method || file.root;
        if (from === file.root && file.source && file.syntax !== 'php' && file.syntax !== 'go') {
          // A module import alone is not a use of the imported value.
          let j = i;
          while (j > 0 && i-j < 128 && t[j-1].line === line && at(j-1) !== ';') j--;
          if (['import', 'from', 'export', 'package'].includes(at(j))) continue;
        }
        const receiver = ['.', '::', '?.'].includes(at(i-1)) ? at(i-2) : '';
        if (receiver && !t[i-2]?.id || ['->','?->'].includes(at(i-1))) continue;
        let scope = from;
        while (parent.has(scope) && !file.localConstants.has(member(scope.id,v)) && !shadow.get(scope)?.has(v)) {
          scope = parent.get(scope);
        }
        if (shadow.get(scope)?.has(receiver || v)) continue;
        let d;
        if (lang === 'php' && at(i - (receiver ? 3 : 1)) === '\\') {
          // Fully qualified PHP constants bypass use aliases and the current namespace.
          let j = i - (receiver ? 3 : 1);
          const parts = receiver ? [receiver] : [];
          while (i - j < 128 && t[j-1]?.id && at(j-2) === '\\') {
            parts.unshift(at(j-1));
            j -= 2;
          }
          if (t[j-1]?.id && !['return','echo','yield','throw','case'].includes(at(j-1))) {
            parts.unshift(file.bindings.aliases.get(at(j-1))?.spec || qualified(file,at(j-1)));
          }
          d = global.get('php:' + member(parts.join('\\'), v));
        } else d = resolve(file, scope, receiver, v);
        if (!d || d.local && (d.local !== scope || i < d.index)) continue;
        if (from === d.node && !d.local) continue;
        const name = receiver ? receiver + at(i-1) + v : v;
        const changed = !!(from.changed && (file.inserted?.has(line) || ['A','?'].includes(file.status)));
        record(from, { key:d.key, line, name, status:changed && d.status==='unchanged' ? 'modified' : d.status, changed });
        if (!d.local || from !== d.node) link(from, d.node, 'constant', line);
      }
    }
  }

  globalThis.branchTraceConstants = { scan, connect };
  globalThis.traceConstant = (graph, files, id, key) => {
    const steps = [], seen = new Set(), lines = new Map();
    let truncated = false;
    function append(step) {
      const identity = JSON.stringify([step.id,step.line,step.kind,step.name]);
      if (seen.has(identity)) return;
      seen.add(identity);
      if (steps.length >= 250) { truncated = true; return; }
      steps.push(step);
    }
    const uses = [];
    for (const node of graph.nodes) {
      const sites = node.constants?.filter(c => c.key === key);
      if (!sites?.length) continue;
      for (const site of sites) {
        if (!lines.has(node.path)) lines.set(node.path, (files.get(node.path)?.content || '').split(/\r?\n/));
        append({id:node.id, line:site.line, name:site.name, changed:site.changed,
          kind:site.definition?'definition':'reference', code:lines.get(node.path)[site.line-1]});
      }
      if (node.kind !== 'constant' && sites.some(s=>!s.definition)) uses.push(node);
    }
    steps.sort((a,b)=>Number(b.kind==='definition')-Number(a.kind==='definition') || Number(b.id===id)-Number(a.id===id));
    for (const node of uses.slice(0,32)) {
      const flow = traceVariable(graph,files,node.id,key,true);
      for (const step of flow.steps) if (step.kind !== 'read' || step.id !== node.id) append(step);
      truncated ||= flow.truncated;
    }
    return {steps, truncated:truncated || uses.length>32};
  };
})();
