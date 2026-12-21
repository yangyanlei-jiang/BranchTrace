// Bounded, source-only variable tracing. Never evaluate repository expressions.
(() => {
  'use strict';

  const words = new Set(('const let var public private protected readonly function class static async await export default ' +
    'from import for while if else of in do new instanceof this super typeof void delete throw return try catch finally ' +
    'continue break switch case yield as interface type extends implements null undefined true false NaN Infinity ' +
    'number string boolean unknown never any object satisfies abstract constructor declare debugger ' +
    'Math Object Array JSON Promise Date console window document globalThis process').split(' '));
  const member = new Set(['->', '?->', '.', '?.', '::']);
  const reserved = {
    java: new Set(('abstract assert boolean break byte case catch char class continue default do double else enum extends false final finally float for if implements import instanceof int interface long native new null package private protected public record return short static strictfp super switch synchronized this throw throws transient true try var void volatile while yield').split(' ')),
    go: new Set(('break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var nil true false _').split(' ')),
    py: new Set(('False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield').split(' '))
  };
  const update = new Set(['+=', '-=', '*=', '/=', '%=', '.=', '??=', '&&=', '||=', '++', '--']);
  const pair = { ')': '(', ']': '[', '}': '{' };

  function tokenize(lines, first, lang, limits) {
    const php = lang === 'php', python = lang === 'py';
    const tokens = [], stack = [];
    const pattern = /\s+|[\w$\u0080-\uffff]+|\?->|\?\?=|&&=|\|\|=|[!=]==|==|!=|>=|<=|->|=>|::|\?\.|\.\.\.|\+\+|--|[+\-*/%.]=|./gy;
    let comment = false, quote = '', bytes = 0;
    for (let row = 0; row < lines.length; row++) {
      const text = lines[row];
      bytes += text.length;
      if (text.length > 4096 || bytes > 131072 || tokens.length >= 16000) {
        limits.truncated = true;
        break;
      }
      for (let p = 0; p < text.length;) {
        if (comment) {
          const end = text.indexOf('*/', p);
          if (end < 0) break;
          comment = false;
          p = end + 2;
          continue;
        }
        if (quote) {
          if (text.startsWith(quote, p)) { p += quote.length; quote = ''; }
          else if (text[p++] === '\\' && !(lang === 'go' && quote === '\x60')) p++;
          continue;
        }
        if (python ? text[p] === '#' : text.startsWith('//', p) || (php && text[p] === '#' && text[p + 1] !== '[')) break;
        if (!python && text.startsWith('/*', p)) { comment = true; p += 2; continue; }
        pattern.lastIndex = p;
        let v = pattern.exec(text)[0];
        p = pattern.lastIndex;
        if (/^\s/.test(v)) continue;
        if (python && /^(?:fr|rf|rb|br|[frbu])$/i.test(v) && /["']/.test(text[p])) continue;
        if (v === "'" || v === '"' || v === '\x60') {
          quote = v;
          if ((python || lang === 'java' && v === '"') && text.startsWith(v + v, p)) {
            quote = v.repeat(3);
            p += 2;
          }
          v = '<literal>';
        } else if ((lang === 'go' || python) && v === ':' && text[p] === '=') {
          v = ':=';
          p++;
        } else if (lang === 'js' && v === '/' && ['=', '(', ',', 'return', '=>'].includes(tokens[tokens.length - 1]?.v)) {
          let inClass = false;
          while (p < text.length) {
            const ch = text[p++];
            if (ch === '\\') p++;
            else if (ch === '[') inClass = true;
            else if (ch === ']') inClass = false;
            else if (!inClass && ch === '/') break;
          }
          while (p < text.length && /[a-z]/i.test(text[p])) p++;
          v = '<literal>';
        }
        const index = tokens.length;
        tokens.push({ v, line: first + row, mate: -1 });
        if ('([{'.includes(v)) stack.push(index);
        else if (stack.length && pair[v] === tokens[stack[stack.length - 1]].v) {
          const open = stack.pop();
          tokens[index].mate = open;
          tokens[open].mate = index;
        }
      }
    }
    return tokens;
  }

  // Commas nested inside argument expressions or parameter defaults do not
  // count as separators. Unknown/destructured parameters keep their position.
  function split(tokens, open, typed = false) {
    const end = tokens[open]?.mate, parts = [];
    let start = open + 1, angle = 0;
    for (let i = start; i < end; i++) {
      if (tokens[i].mate > i) { i = tokens[i].mate; continue; }
      const v = tokens[i].v;
      if (typed && v === '<') angle++;
      else if (typed && v === '>' && angle) angle--;
      else if (!angle && v === ',') { parts.push([start, i]); start = i + 1; }
    }
    if (start < end) parts.push([start, end]);
    return parts;
  }

  function parse(node, file, limits) {
    if (!file?.content || !node) return;
    const path = node.path || file.path || '';
    const ext = path.split('.').pop().toLowerCase();
    const php = /^(php|inc|phtml)$/.test(ext);
    const lang = php ? 'php' : /^(?:[cm]?[jt]sx?|vue)$/.test(ext) ? 'js' : ext;
    const java = lang === 'java', go = lang === 'go', python = lang === 'py';
    if (!php && lang !== 'js' && !java && !go && !python) return;
    const first = Math.max(1, node.line || 1), source = file.content.split(/\r?\n/);
    const last = Math.min(source.length, node.endLine || source.length);
    if (last - first >= 1200) limits.truncated = true;
    const lines = source.slice(first - 1, Math.min(last, first + 1199));
    let syntax = lines;
    if (/\.vue$/i.test(path) && lines.some(line => /<script(?:\s|>)/i.test(line))) {
      let inside = false;
      syntax = lines.map(line => {
        const start = line.search(/<script(?:\s|>)/i);
        if (start >= 0) { inside = true; line = line.slice(line.indexOf('>', start) + 1); }
        const end = line.search(/<\/script>/i);
        const text = inside ? (end >= 0 ? line.slice(0, end) : line) : '';
        if (end >= 0) inside = false;
        return text;
      });
    }
    const t = tokenize(syntax, first, lang, limits);
    const at = i => t[i]?.v;
    const isName = value => !!value && value.length <= 128 &&
      (php ? /^\$[a-zA-Z_\u0080-\uffff]/.test(value) && value !== '$this' :
        /^[a-zA-Z_$\u0080-\uffff]/.test(value) && !(reserved[lang] || words).has(value));
    let body = 0, end = t.length, implicit = false;
    const params = [], vars = new Map(), seen = new Map(), assignments = new Map(), skipped = new Map();
    const variable = i => {
      const name = at(i);
      vars.set(i, name);
      if (!seen.has(name)) seen.set(name, { name, line: t[i].line });
    };

    if (node.kind !== 'file') {
      const decl = t.findIndex((token, i) => {
        if (token.v !== node.name) return false;
        if (python) return at(i - 1) === 'def';
        if (go) return ['func', ')'].includes(at(i - 1)) && ['(', '['].includes(at(i + 1));
        if (java) return at(i + 1) === '(' && ['{', 'throws'].includes(at(t[i + 1].mate + 1));
        return ['(', '=', ':', '<'].includes(at(i + 1));
      });
      let start = decl + 1;
      if (node.kind === 'route') {
        const fn = t.findIndex(tok => tok.v === (go ? 'func' : 'function'));
        const arrow = t.findIndex(tok => tok.v === '=>');
        if (fn >= 0) start = fn + 1;
        else if (!php && arrow > 0) start = at(arrow - 1) === ')' ? t[arrow - 1].mate : arrow - 1;
        else return;
      } else if (decl < 0) return;
      if ((go || python) && at(start) === '[' && t[start].mate > start) start = t[start].mate + 1;
      if (['=', ':'].includes(at(start))) start++;
      if (at(start) === 'async') start++;
      if (at(start) === 'function') start++;
      if (at(start) === '<') {
        while (start < t.length && at(start) !== '>') start++;
        start++;
      }
      if (at(start) === '(' && t[start].mate > start) {
        for (const [begin, finish] of split(t, start, java || lang === 'js')) {
          let i = begin;
          if (python && (['*', '/'].includes(at(i)) && finish === i + 1 ||
              node.owner && begin === start + 1 && ['cls', 'self'].includes(at(i)))) continue;
          if (java) {
            // Modifiers, annotations and generic types precede a Java parameter.
            i = finish - 1;
            while (i >= begin && at(i) === ']') i = t[i].mate - 1;
            if (i < begin) { params.push(null); continue; }
          }
          if (!php && ['[', '{'].includes(at(i))) { params.push(null); continue; }
          if (!go) while (i < finish && !isName(at(i)) && at(i) !== '=') i++;
          if (i >= finish || !isName(at(i))) params.push(null);
          else { variable(i); params.push(i); }
        }
        body = t[start].mate + 1;
      } else if (!php && isName(at(start)) && at(start + 1) === '=>') {
        params.push(start);
        variable(start);
        body = start + 1;
      } else return;
      if (python) {
        while (body < end && at(body) !== ':') body = t[body].mate > body ? t[body].mate + 1 : body + 1;
        body++;
      } else {
        while (body < end && !['{', '=>'].includes(at(body))) body++;
      }
      if (!python && at(body) === '=>') {
        body++;
        implicit = at(body) !== '{';
      }
      if (!python && at(body) === '{') {
        if (t[body].mate > body) end = t[body].mate;
        body++;
      }
    }
    // A Python statement's indentation is significant only outside brackets.
    const indent = line => lines[line - first]?.match(/^[ \t]*/)[0].replace(/\t/g, '        ').length || 0;
    let pythonGroup = -1;
    for (let i = body; i < end; i++) {
      const v = at(i), prev = at(i - 1), next = at(i + 1);
      // Keep local scopes separate. Nested named functions are graph nodes of
      // their own, and a file-level selection must not merge their variables.
      if (python && (v === 'class' || v === 'def')) {
        const level = indent(t[i].line);
        let j = i + 1;
        while (j < end && (t[j].line === t[j - 1].line || indent(t[j].line) > level)) {
          j = t[j].mate > j ? t[j].mate + 1 : j + 1;
        }
        skipped.set(i, j - 1);
        i = j - 1;
        continue;
      }
      if (v === 'function' || v === 'class' || (go && v === 'func') || (!php && v === '=>' && next === '{')) {
        let brace = i + 1;
        while (brace < end && !['{', ';'].includes(at(brace))) brace++;
        if (at(brace) === '{' && t[brace].mate > brace) {
          skipped.set(i, t[brace].mate);
          i = t[brace].mate;
          continue;
        }
      }
      if (python && ['(', '[', '{'].includes(v)) pythonGroup = Math.max(pythonGroup, t[i].mate);
      if (!isName(v) || member.has(prev)) continue;
      if (java || go || python) {
        // Collect bindings before uses so package names, annotation arguments,
        // class names and Python keyword argument labels stay out of watches.
        if (next === '(' || python && next === '=' && i < pythonGroup) continue;
        let op = i + 1;
        if (python && next === ':' && i > pythonGroup) {
          op++;
          while (op < end && t[op].line === t[i].line && !['=', ';'].includes(at(op))) {
            op = t[op].mate > op ? t[op].mate + 1 : op + 1;
          }
        }
        if (go && prev === 'var' && !['=', ':='].includes(next)) {
          while (op < end && t[op].line === t[i].line && !['=', ';'].includes(at(op))) op++;
        }
        const assigned = ['=', ':='].includes(at(op));
        const binding = assigned || (python && ['for', 'as'].includes(prev)) ||
          (go && (prev === 'var' || next === ',' && [':=', '='].includes(at(i + 3)))) ||
          (java && [';', ':'].includes(next) && (/^[\w$]/.test(prev) || ['>', ']'].includes(prev)) && prev !== 'return');
        if (!binding && !seen.has(v)) continue;
        variable(i);
        if (assigned) assignments.set(i, op);
        if (op > i + 1) i = op - 1;
        continue;
      }
      if (!php && (next === '(' || next === ':' && !['const', 'let', 'var'].includes(prev) ||
        ['new', 'import', 'as', 'interface', 'type'].includes(prev) || /^[A-Z]/.test(v) && next === '.')) continue;
      variable(i);
      if (next === '=') assignments.set(i, i + 1);
      if (!php && next === ':' && ['const', 'let', 'var'].includes(prev)) {
        let op = i + 2;
        while (op < end && op - i < 64 && !['=', ';'].includes(at(op))) {
          if (t[op].mate > op) op = t[op].mate;
          op++;
        }
        if (at(op) === '=') assignments.set(i, op);
        i = op - 1;
      }
    }
    return {
      node, php, python, t, at, params, vars, body, end, implicit, assignments, skipped,
      names: [...seen.values()], code: line => lines[line - first]
    };
  }

  globalThis.variablesAt = (node, file) => parse(node, file, {})?.names || [];
  globalThis.branchTraceVariableSyntax = Object.freeze({ parse, tokenize });

  // Find the end of a simple assignment or return expression. Skip paired
  // expressions, including calls that span multiple lines.
  function expressionEnd(ctx, start) {
    const { t, at, end, php } = ctx;
    for (let i = start; i < end && i < start + 1024; i++) {
      if ([';', ',', '}', ')', ']'].includes(at(i))) return i;
      if (at(i) === '=') return start; // Chained assignment is not a direct alias.
      if (!php && i > start && t[i].line > t[i - 1].line &&
          !member.has(at(i)) && !['+', '-', '*', '/', '||', '&&', '=', '?', ':'].includes(at(i - 1))) return i;
      if (t[i].mate > i) i = t[i].mate;
      if (i + 1 >= end) return end;
    }
    return start;
  }

  globalThis.traceVariable = (graph, files, nodeId, name, constant = false) => {
    const result = { steps: [], truncated: false };
    if (!graph || !files || !name) return result;
    const nodes = new Map(), out = new Map(), incoming = new Map(), parsed = new Map(), active = new Set(), emitted = new Set();
    const stop = () => { result.truncated = true; };
    if (graph.nodes.length > 50000 || graph.edges.length > 100000) stop();
    for (const node of graph.nodes.slice(0, 50000)) nodes.set(node.id, node);
    for (const edge of graph.edges.slice(0, 100000)) {
      if (edge.kind !== 'call' || !nodes.has(edge.to)) continue;
      if (!out.has(edge.from)) out.set(edge.from, []);
      out.get(edge.from).push(edge);
      if (!incoming.has(edge.to)) incoming.set(edge.to, []);
      incoming.get(edge.to).push(edge);
    }
    function get(id) {
      if (parsed.has(id)) return parsed.get(id);
      if (parsed.size >= 48) return stop();
      const node = nodes.get(id);
      const context = node && parse(node, files.get(node.path), result);
      parsed.set(id, context);
      return context;
    }
    function emit(ctx, i, kind, from) {
      const id = ctx.node.id, token = ctx.t[i];
      const key = JSON.stringify([id, token.line, token.v, kind, from]);
      if (emitted.has(key)) return;
      if (result.steps.length >= 250) return stop();
      emitted.add(key);
      const step = { id, name: token.v, line: token.line, kind, code: ctx.code(token.line) };
      if (from) step.from = from;
      result.steps.push(step);
    }

    let visits = 0, budget = 160000;
    function walk(ctx, inputs, resume) {
      const { node, t, at, params, vars, body, end, php } = ctx;
      if (active.has(node.id) || active.size >= 14 || ++visits > 80) return stop();
      active.add(node.id);
      const tracked = new Set(inputs.keys()), pending = new Map(), passed = new Set(), returns = new Map();
      const consumed = new Set();
      const targets = new Map();
      const after = (i, action) => {
        if (!pending.has(i)) pending.set(i, []);
        pending.get(i).push(action);
      };
      const key = (line, method) => line + '/' + (php ? method.toLowerCase() : method);
      for (const edge of out.get(node.id) || []) {
        const k = key(edge.line, edge.callName || nodes.get(edge.to).name);
        targets.set(k, targets.has(k) ? null : edge.to);
      }
      const callSites = new Set();
      for (let i = body; i < end; i++) {
        if (at(i + 1) !== '(') continue;
        const k = key(t[i].line, at(i));
        if (callSites.has(k)) targets.delete(k);
        else callSites.add(k);
      }
      if (resume == null) {
        for (const i of params) if (i != null && tracked.has(at(i))) emit(ctx, i, 'parameter', inputs.get(at(i)));
      }

      // Trace only simple dependencies. A variable passed into an unknown
      // function is not assumed to be the value returned by that function.
      function dependency(start, limit) {
        for (let i = start; i < limit && i - start < 128; i++) {
          if (tracked.has(vars.get(i))) return i;
          if (t[i].mate > i && at(i) === '(' && /^[\w$]/.test(at(i - 1)) &&
              !['return', 'min', 'max', 'round', 'abs', 'Number', 'String'].includes(at(i - 1))) i = t[i].mate;
        }
      }
      let returned;
      function trackReturn(start) {
        const limit = expressionEnd(ctx, start);
        const source = dependency(start, limit);
        if (source != null) {
          returned = at(source);
          consumed.add(source);
          emit(ctx, source, 'return');
        } else if (limit > start) after(limit, () => { returned = returns.get(limit - 1) || returned; });
      }
      if (ctx.implicit && resume == null) trackReturn(body);
      for (let i = resume ?? body; i <= end; i++) {
        if (--budget < 0 || result.steps.length >= 250) { stop(); break; }
        for (const action of pending.get(i) || []) action();
        if (i === end) break;
        if (ctx.skipped.has(i)) { i = ctx.skipped.get(i); continue; }
        const v = at(i), next = at(i + 1), prev = at(i - 1);
        if (next === '(' && t[i + 1].mate > i) {
          const id = targets.get(key(t[i].line, v));
          if (id) {
            const child = get(id), close = t[i + 1].mate;
            if (child) {
              const bindings = new Map();
              let pos = 0;
              for (const [start, finish] of split(t, i + 1)) {
                if (at(start) === '...') break;
                let arg = start, param = child.params[pos++];
                if ((php && at(arg + 1) === ':') || (ctx.python && at(arg + 1) === '=')) {
                  param = child.params.find(p => p != null && child.at(p) === (php ? '$' : '') + at(arg));
                  arg += 2;
                }
                if (param == null) continue;
                const source = dependency(arg, finish);
                if (source == null) continue;
                passed.add(source);
                bindings.set(child.at(param), at(source));
              }
              if (bindings.size) after(close, () => {
                const value = walk(child, bindings);
                if (value) returns.set(close, value);
              });
            }
          }
        }
        if (v === 'return') trackReturn(i + 1);
        if (!vars.has(i)) continue;
        if (ctx.assignments.has(i)) {
          const start = ctx.assignments.get(i) + 1, limit = expressionEnd(ctx, start);
          const source = dependency(start, limit);
          const same = source != null && at(source) === v;
          if (same) consumed.add(source);
          if (tracked.has(v)) emit(ctx, i, same ? 'update' : 'write');
          if (limit > start) after(limit, () => {
            const from = returns.get(limit - 1) || at(source);
            if (from && from !== v) {
              tracked.add(v);
              emit(ctx, i, source === start && limit === start + 1 ? 'alias' : 'write', from);
            } else if (!from && (!inputs.has(v) || inputs.get(v))) tracked.delete(v);
          });
        } else if (tracked.has(v)) {
          let cursor = i + 1;
          while (cursor < end && cursor - i < 32) {
            if (member.has(at(cursor))) cursor += 2;
            else if (at(cursor) === '[' && t[cursor].mate > cursor) cursor = t[cursor].mate + 1;
            else break;
          }
          if (update.has(prev) || update.has(at(cursor)) || at(cursor) === '=') emit(ctx, i, 'update');
          else if (passed.has(i)) emit(ctx, i, 'pass');
          else if (!consumed.has(i)) emit(ctx, i, 'read');
        }
      }
      active.delete(node.id);
      return returned;
    }
    const context = get(nodeId);
    if (!context) return result;
    const seeds = new Map();
    if (constant) {
      // Match only resolved reads. A same-spelled member on a different class
      // must not start a second data flow in the same method.
      const sites = new Map();
      for (const site of context.node.constants || []) {
        if (site.key === name && !site.definition) sites.set(site.line + '/' + site.name, site);
      }
      for (let i = context.body; i < context.end; i++) {
        const token = context.t[i];
        const label = member.has(context.at(i-1)) ? context.at(i-2) + context.at(i-1) + token.v : token.v;
        if (!sites.has(token.line + '/' + label)) continue;
        token.v = label;
        context.vars.set(i,label);
        seeds.set(label, undefined);
      }
    } else if (context.names.some(item => item.name === name)) seeds.set(name, undefined);
    if (!seeds.size) return result;
    const returned = walk(context, seeds);
    // If the user started inside a callee, resume in callers only when a
    // direct assignment receives this precise call. Never match by name alone.
    const queue = returned ? [[context.node, returned]] : [];
    const visited = new Set([nodeId]);
    for (const [child, from] of queue) {
      for (const edge of incoming.get(child.id) || []) {
        if (visited.has(edge.from)) continue;
        if (visits >= 80 || parsed.size >= 48 || budget < 0) { stop(); return result; }
        const parent = get(edge.from);
        if (!parent) continue;
        const { t, at, php } = parent;
        const called = edge.callName || child.name;
        const same = value => php ? value?.toLowerCase() === called.toLowerCase() : value === called;
        const calls = [];
        for (let i = parent.body; i < parent.end; i++) {
          if (t[i].line === edge.line && at(i + 1) === '(' && same(at(i))) calls.push(i);
        }
        if (calls.length !== 1 || out.get(edge.from).some(e => e !== edge && e.line === edge.line && same(e.callName || nodes.get(e.to).name))) continue;
        const call = calls[0], close = t[call + 1].mate;
        if (close <= call) continue;
        let start = call;
        while (start > parent.body && member.has(at(start - 1)) && /^[\w$]/.test(at(start - 2))) start -= 2;
        if (at(start - 1) === 'await') start--;
        if (!['=', ':='].includes(at(start - 1)) || expressionEnd(parent, start) !== close + 1) continue;
        const lhs = [...parent.assignments.keys()].find(i => parent.assignments.get(i) === start - 1);
        if (lhs == null) continue;
        visited.add(edge.from);
        emit(parent, lhs, 'write', from);
        const next = walk(parent, new Map([[at(lhs), from]]), close + 1);
        if (next) queue.push([parent.node, next]);
      }
    }
    return result;
  };
})();
