# 给 BranchTrace 添加语言插件

将一个 JavaScript 文件放入源码的 `Web/plugins/`，运行 `bash build.sh` 并重新打开构建出的应用。宿主按文件名加载随应用打包的插件，先执行 `Web/analyzer.js`，再执行各插件的注册代码。Git 读取器根据注册的扩展名查找上游文件，无需再改 Swift。

插件会读取仓库源代码。只打包经过审查的插件，不执行仓库文本，也不向外发送数据。插件需要能在 Web Worker 中同步运行，不依赖 DOM、Node.js 或网络。分支里出现的插件文件只当作普通源码处理。

## 最小示例

假设某种脚本语言的每一行都有一个任务，形如 `placeOrder -> reserve` 或 `reserve`。把下面的代码保存为 `Web/plugins/tasks.js`，就可以分析扩展名为 `.tasks` 的文件。

```js
BranchTrace.register({
  id: 'tasks',
  name: 'Tasks',
  extensions: ['tasks'],
  analyze({ source, symbol, reference }) {
    source.split('\n').forEach((row, index) => {
      const match = /^\s*(\w+)(?:\s*->\s*(\w+))?\s*$/.exec(row);
      if (!match) return;
      const line = index + 1;
      const from = symbol({ name: match[1], line, endLine: line });
      if (match[2]) reference({ from, name: match[2], line });
    });
  }
});
```

如果只修改 `reserve` 所在行，应用会保留未改动的上游 `placeOrder`，并把差异关联到 `reserve`。插件只负责识别定义和引用，核心统一计算行数、分配 Git 补丁、去除无关节点并遍历调用图。

## 注册与解析接口

`BranchTrace.register(plugin)` 对每个插件调用一次，注册失败会抛出异常。每个插件需使用唯一的 `id` 和扩展名。

| 注册字段 | 约定 |
| --- | --- |
| `id` | 以小写英文字母开头，其后可包含小写字母、数字和短横线 |
| `name` | 显示名称 |
| `extensions` | 非空数组，扩展名仅含字母或数字，无点号 |
| `family` | 可选，默认使用 `id`。同一组共享跨文件符号，如 JavaScript、TypeScript 和 Vue 共用 `js` |
| `caseInsensitive` | 可选，启用函数名和方法名的大小写折叠 |
| `analyze(context)` | 每个有内容的匹配文件调用一次，通过上下文方法报告结果 |
| `connect(files, link, lex)` | 可选。当前版本的所有同插件文件解析完后调用一次，供插件按包名、类型或导入建立跨文件连线 |

`context` 提供以下字段和方法。所有行号从 1 开始，包含结束行。

| 接口 | 用法 |
| --- | --- |
| `path`、`source` | 仓库相对路径和 UTF-8 文本。删除的文件提供删除前文本 |
| `root` | 文件级节点，用于顶层调用 |
| `lex(source, language)` | 按 `js`、`php`、`java`、`go` 或 `python` 规则分词。词元包含 `v`、`line`、`id`、`mate`（配对括号的下标），字符串带 `literal`，跨行词元带 `endLine`。超出分词预算时返回 `null` |
| `metadata` | 每个文件独立的对象，可存放导入、接收者类型和待解析调用。在 `connect` 中通过 `file.metadata` 读取，跳过没有源码的文件 |
| `symbol({name, line, endLine, kind, owner, route, defaultExport})` | 返回节点。前三项必填。`kind` 支持 `function`（默认）、`method`、`controller`、`route`。`owner` 填类名。`route` 填 HTTP 入口标签，如 `POST /orders`。`defaultExport` 为布尔值 |
| `reference({from, name, receiver, line, kind})` | `from` 使用 `symbol` 返回的节点，默认使用 `root`。`name` 填目标函数或方法名，`receiver` 可选，填接收者或类名。`line` 填调用行。普通调用使用 `call`（默认），路由注册使用 `route` |
| `dependency(spec, line, local, name)` | 记录显式导入，例如 `dependency('./orders', 2, 'place', 'create')`。`local` 为本地别名，省略表示只记录模块依赖。导出名 `name` 默认是 `default` |

`connect` 通过 `link(from, to, kind, line, callName)` 建立连线。前两个参数是 `symbol` 返回的节点，`kind` 一般为 `call` 或 `route`。当实际调用使用别名时，最后一个参数传入源码中的调用名，以便从代码跳转和追踪实参。插件应跳过无法消歧的目标。可参考 [Java](Web/plugins/java.js) 的重载和接口实现、[Go](Web/plugins/go.js) 的包索引及 [Python](Web/plugins/python.js) 的作用域解析。

应用可能用同一个插件再次分析变更文件的旧版本，以区分新增和修改的方法。请将每次分析的状态保存在 `metadata` 中，避免在全局缓存节点或源码。

PHP、JavaScript、TypeScript 和 Vue 插件共用 `BranchTrace.script(options)`，返回一个 `analyze` 函数。`syntax` 可选 `js`（默认）或 `php`，`extract(source)` 用于提取保留原始行号的脚本，`router(receiver, operator)` 判断 HTTP 路由对象，`decorators` 启用常见 HTTP 装饰器识别。

[Laravel 插件](Web/plugins/php.js) 通过 `routeInfo(tokens)` 解析静态 `prefix` 和 `controller` 分组。该方法返回以 HTTP 动词的词元下标为键的 `Map`。值为 `{ path, controller }` 时使用完整路径，值为 `null` 时跳过不确定的路由。核心将相应的值传给 `handler(tokens, last, info)`，后者根据最后一个回调参数识别接收者和方法名。语法差异较大的语言建议直接实现 `analyze`。

## 验证与边界

加载后可通过 `BranchTrace.plugins()` 查看元信息，`BranchTrace.extensions()` 返回 Git 上下文扫描使用的扩展名。用 Node.js 从项目根目录验证内置示例，无需安装包。

```sh
node - <<'JS'
const fs = require('node:fs')
require('./Web/analyzer.js')
require('./Web/changes.js')
for (const file of fs.readdirSync('Web/plugins').sort()) {
  if (file.endsWith('.js')) require('./Web/plugins/' + file)
}
require('./Web/example.js')
const graph = analyzeTrace(exampleSnapshot())
console.log(BranchTrace.plugins(), graph.entries, graph.warnings)
JS
```

静态分析优先按显式导入、接收者、局部定义和唯一的同组符号匹配。重名目标无法消歧时会略过相应连线。动态路由、容器绑定、运行时分派、模板表达式以及复杂的路径别名可能导致遗漏或误判。同一段 Git 补丁可能跨越多个方法。解析失败、文件过大或无匹配插件时仍保留文件级变更。
