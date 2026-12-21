// Preserve the line numbers of script and script setup sections for Git hunks.
BranchTrace.register({
  id: 'vue',
  name: 'Vue',
  family: 'js',
  extensions: ['vue'],
  analyze: BranchTrace.script({
    extract(source) {
      const pieces = [];
      let inside = false;
      for (const line of source.split('\n')) {
        const start = line.search(/<script(?:\s|>)/i);
        if (start >= 0) inside = true;
        const value = start >= 0 ? line.slice(line.indexOf('>', start) + 1) : line;
        const end = value.search(/<\/script>/i);
        pieces.push(inside ? (end >= 0 ? value.slice(0, end) : value) : '');
        if (end >= 0) inside = false;
      }
      return pieces.join('\n');
    }
  })
});
