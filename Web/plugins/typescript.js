BranchTrace.register({
  id: 'typescript',
  name: 'TypeScript',
  family: 'js',
  extensions: ['ts', 'tsx', 'mts', 'cts'],
  analyze: BranchTrace.script({
    decorators: true,
    router: receiver => /^(?:app|server|fastify|api|router|[\w$]+Router)$/i.test(receiver)
  })
});
