BranchTrace.register({
  id: 'javascript',
  name: 'JavaScript',
  family: 'js',
  extensions: ['js', 'jsx', 'mjs', 'cjs'],
  analyze: BranchTrace.script({
    router: receiver => /^(?:app|server|fastify|api|router|[\w$]+Router)$/i.test(receiver)
  })
});
