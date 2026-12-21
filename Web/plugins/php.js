BranchTrace.register({
  id: 'php',
  name: 'PHP / Laravel',
  extensions: ['php', 'phtml', 'inc'],
  caseInsensitive: true,
  analyze: BranchTrace.script({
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
        if (at(end - 1) === 'class' && at(end - 2) === '::' && tokens[end - 3]?.id) return at(end - 3);
      }
      for (let i = 0; i < tokens.length; i++) {
        if (at(i + 1) !== '::' || at(i).toLowerCase() !== 'route') continue;
        while (groups.length && i > groups[groups.length - 1].end) groups.pop();
        const parent = groups[groups.length - 1];
        let prefix = parent ? parent.prefix : '', controller = parent?.controller;
        let method = i + 2;
        for (let depth = 0; depth < 24 && at(method + 1) === '('; depth++) {
          const name = at(method).toLowerCase();
          const end = tokens[method + 1].mate;
          if (end <= method) break;
          const stop = at(end - 1) === ',' ? end - 1 : end;
          const arg = method + 2;
          if (name === 'prefix') {
            prefix = stop === arg + 1 ? join(prefix, tokens[arg]) : null;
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
                } else if (tokens[j].literal === 'controller') {
                  controller = controllerName(j + 5);
                }
              }
              body = close + 2;
            }
            if (at(body) === 'static') body++;
            if (['function', 'fn'].includes(at(body))) groups.push({ end, prefix, controller });
            break;
          } else if (!['middleware', 'name', 'domain', 'where', 'namespace'].includes(name)) {
            if (parent || method > i + 2) {
              const path = join(prefix, tokens[arg]);
              routes.set(method, path == null ? null : { path, controller });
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
      if (token.v === ']') {
        const action = last - (tokens[last - 1].v === ',' ? 2 : 1);
        if (token.mate >= 0 && tokens[action]?.literal && tokens[action - 2]?.v === 'class') {
          return { receiver: tokens[action - 4].v, name: tokens[action].literal };
        }
      } else if (token.literal?.includes('@')) {
        const [controller, name] = token.literal.split('@');
        return { receiver: controller.split('\\').pop(), name };
      } else if (info?.controller && token.literal) {
        return { receiver: info.controller, name: token.literal };
      } else if (token.v === 'class' && tokens[last - 1].v === '::') {
        return { receiver: tokens[last - 2].v, name: '__invoke' };
      }
    }
  })
});
