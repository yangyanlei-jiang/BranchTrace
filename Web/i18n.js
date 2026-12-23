'use strict';
// Only UI labels and application diagnostics go through this dictionary.
// File names, Git refs and source code always render verbatim.
let language = 'en';
let platform = 'macos';
const shortcut = text => platform==='windows' ? text.replaceAll('⌘','Ctrl+') : text;
const english = {
  '配置 IDE · 双击代码跳转至对应行':'Configure IDE · Double-click code to open that line',
  '当前工作区没有可定位的文件。':'This file is unavailable in the working tree.',
  '双击在 IDE 中打开当前工作区的文件，内容和行号可能不同。':'Double-click opens the working tree file in your IDE. Its contents and line numbers may differ.',
  '检查更新':'Check for updates','在文件资源管理器中显示':'Show in File Explorer',
  '部分常量无法解析。':'Some constants could not be resolved.',
  '关闭':'Close','使用说明':'Help','GIT 分支分析':'GIT BRANCH REVIEW',
  '从接口出发，<br>看清每一步改动。':'Trace changes<br>from the endpoint.',
  '关联本地仓库，将当前分支的代码改动串成调用链。<br>点击任意节点，查看对应的源码和差异。':'Follow the calls behind a Git diff. Select a step to see the code and what changed on this branch.',
  '关联 Git 仓库':'Open repository','体验示例':'Try example','语言插件':'Plugins',
  '本地只读分析':'Local, read-only analysis','最近打开':'Recent repositories','清空记录':'Clear history',
  '拖入项目文件夹或任意项目文件，自动关联 Git 仓库。':'Drop a project folder or file here to open its Git repository.',
  '暂时无法完成分析':'Unable to analyze repository','重新选择仓库':'Choose repository',
  '语言插件未能初始化。':'Could not load language plugins. ','已退回文件视图。':'Showing file diffs only. ',
  '正在追溯调用链…':'Tracing calls…','分析超过 25 秒。':'Analysis timed out after 25 seconds.',
  '起始页 ⌘0':'Home ⌘0','示例仓库':'Example repository','示例':'Demo','当前分支':'Current branch',
  '切换项目':'Switch project','新增项目':'Add project',
  '改动最多的接口':'Endpoint with the most changes',
  '比较基准':'Base','包括暂存、未暂存及未跟踪文件的最终内容':'Include staged, unstaged and untracked changes',
  '包含工作区':'Working tree','刷新分析 ⌘R':'Refresh ⌘R','打开其他仓库 ⌘O':'Open repository ⌘O',
  '个已加载':'loaded','本地分析完成':'Analyzed locally','共同祖先 → 左侧提交':'Merge base → Left commit',
  '空目录':'Empty tree','未提交':'No commits','本地只读':'Read-only','选择比较基准':'Choose base',
  '分析分支':'Source branch','选择分析分支':'Choose source branch','交换左右分支':'Swap branches',
  '仅当左侧为当前分支或 HEAD 时可包含工作区':'Select the checked-out branch or HEAD on the left to include local changes',
  '显示左侧分支从共同祖先以来的改动。选择或交换分支不会改变工作区。':'Review changes on the left since the common ancestor. Selecting or swapping branches leaves your working tree untouched.',
  '分析分支已不存在，请重新选择分支。':'The source branch no longer exists. Choose a different branch.',
  '左侧分支自共同祖先以来没有改动。试试交换左右分支。':'The left branch has no changes since the common ancestor. Try swapping branches.',
  '搜索本地或远程分支':'Search local or remote-tracking branches','当前提交':'Current commit',
  '上一次提交':'Previous commit','没有匹配的分支':'No matching branches','入口':'Traces','文件':'Files',
  '仓库根目录':'Repository root','根目录':'Repository root','接口入口':'API endpoints','函数与模块':'Functions and modules',
  '独立改动':'Unlinked changes','链路节点':'Matching nodes','变更文件':'Changed files',
  '搜索文件或路径':'Search files','筛选文件':'Filter files','清除筛选':'Clear filters','全部文件':'All files',
  '按状态':'By status','按改动量':'By size','变更类型':'Change type','改动位置':'Change location',
  '未跟踪':'Untracked','新增':'Added','已修改':'Modified','已删除':'Deleted','已重命名':'Renamed',
  '已复制':'Copied','合并冲突':'Conflicted','类型变更':'Type changed','待解决':'Unresolved',
  '已提交':'Committed','已暂存':'Staged','工作区':'Working tree',
  '未能读取部分文件的改动位置，仍可查看整体差异。':'Some file change locations could not be read. The combined diff is still available.',
  '显示前 1,000 个入口，请搜索以缩小范围。':'Showing the first 1,000 items. Search to narrow the list.',
  '没有匹配结果':'No matches','暂无改动':'No changes','使用 BranchTrace':'Using BranchTrace','分析提示':'Analysis notes',
  '复制文件路径':'Copy file path','路径复制成功':'Path copied','复制失败，请重试':'Could not copy the path. Try again.',
  '已复制路径':'Path copied','正在读取 Git 差异…':'Reading Git diff…','正在加载语言插件…':'Loading plugins…',
  '仅加载随应用分发的插件。未匹配插件的改动仍可查看文件差异。':'Only bundled plugins run. Files without a plugin still have a diff view.',
  '开发者可在源码的 Web/plugins 目录注册新语言，重新构建后生效。详见 PLUGINS.md。':'To add a language, register it in Web/plugins and rebuild the app. See PLUGINS.md.',
  '没有可显示的文本差异。':'No text diff available.','该节点未改动。':'This node is unchanged.',
  '选择节点查看代码':'Choose a node to inspect its code','当前没有可显示的源码。':'No source available.',
  '上游':'Caller','引用':'Import','调用':'Calls','代码详情':'Code details','复制文件路径和行号':'Copy path and line',
  '常量':'Constant','常量引用':'Constant reference','引用方':'Referenced by','追踪常量':'Track constant',
  '追踪变量':'Track variable','全部变更':'All changes','选择改动项':'Choose a change',
  '在访达中显示':'Show in Finder','未改动':'Unchanged','原路径':'Previous path','节点改动':'Node diff',
  '文件差异':'File diff','删除前源码':'Before deletion','源码':'Source','自动换行':'Wrap lines',
  '上一页':'Previous','下一页':'Next','相邻节点':'Related nodes','调用链路':'Call graph',
  '没有检测到改动':'No changes found','可以切换比较基准或包含工作区后再试。':'Choose another base or include your working tree.',
  '缩小':'Zoom out','原始大小':'Actual size','放大':'Zoom in','适应画布':'Fit graph','搜索接口、函数、文件':'Search routes, code, files',
  '拖动调整宽度':'Drag to resize','有改动':'Changed','全屏':'Full screen','退出全屏':'Exit full screen',
  '查看代码':'Show code','收起代码':'Hide code','版本推断':'Inferred version','管道':'Pipeline','文件引用':'Import',
  '选择关联入口':'Choose a caller or route','选择改动方法':'Choose a change','全部方法':'All methods',
  '方法外改动':'File-level edits','未找到调用关系':'No linked calls found','当前文件没有改动，已打开所在仓库。':'Opened the repository. This file has no changes.',
  '部分源文件过于复杂，仅显示文件差异。':'Some files are too complex to trace. Their file diffs are still available.',
  '仓库数据超过读取上限，请选择范围更小的比较基准。':'Repository data exceeds the read limit. Choose a narrower comparison.',
  '无法启动 Git。请安装 Apple 命令行工具，并检查文件夹访问权限。':'Cannot run Git. Install Xcode Command Line Tools and check folder permissions.',
  'Git 读取超时或被中断。请选择更小的比较范围再试。':'Git timed out or stopped. Try a narrower comparison.',
  'Git 仓库路径或分支名不是 UTF-8。':'A path or branch name is not UTF-8.',
  '请安装 Git 并选择本地仓库文件夹。':'Install Git and select a local repository.',
  '无法打开 Git 工作区。请选择本地仓库目录，并确认已安装 Git 且允许访问该目录。':'Cannot open a Git working tree here. Choose a file or folder in a local repository and check Git and folder permissions.',
  '仓库的 Git 过滤器配置无法安全禁用。':'Could not safely disable repository filters.',
  '比较基准已不存在，请重新选择仓库或基准分支。':'The base no longer exists. Choose another base or reopen the repository.',
  '当前分支还没有提交，使用空目录作为比较基准。':'The branch has no commits. Comparing against an empty tree.',
  '两个分支没有可用的共同祖先，请选择其他基准或检查浅克隆历史。':'No merge base found. Choose a different branch or check shallow clone history.',
  'Git 输出超过 96 MiB，已保留文件和行数统计，省略补丁。':'Git output exceeded 96 MiB. Only file and line counts are available.',
  '无法解析 Git 差异，请确认变更文件名使用 UTF-8。':'Cannot read the Git diff. Check that file paths use UTF-8.',
  '无法解析 Git 文件状态。':'Cannot parse file status.','符号链接，仅展示链接本身':'Symbolic link. Only the link is shown.',
  'Git 子模块':'Git submodule','无法解析 Git 行数统计。':'Cannot parse Git line counts.',
  'Git 文件统计与变更列表不匹配。':'Git statistics and changed paths do not match.',
  '二进制文件或超过 8 MiB 的文件':'Binary file or larger than 8 MiB',
  '补丁过大或不是 UTF-8，已省略':'Patch omitted due to size or encoding',
  '有已从暂存区移除又在本地新增的同名文件，仅显示已跟踪部分。':'A removed file was recreated as untracked. Only tracked changes are shown.',
  '无法读取仓库目录。':'Cannot read the repository folder.','文件过大、无法读取或已达到扫描上限':'File too large or unreadable',
  '二进制文件或非 UTF-8 文本':'Binary or non-UTF-8 file','空文件':'Empty file','补丁超过展示上限':'Patch too large to display'
};
function tr(key) {
  if (platform==='windows' && key==='在访达中显示') key='在文件资源管理器中显示';
  return shortcut(language==='en' ? english[key] ?? key : key);
}
function amount(n,en,zh,plural=en+'s') {
  return language==='en' ? n+' '+(n===1?en:plural) : n+' '+zh;
}
function diagnostic(message) {
  if (!message || language==='zh') return message;
  if (english[message]) return english[message];
  const formats = [
    [/^Git 无法执行 (.+?)。/, 'Git $1 failed. Check permissions, refs and local objects.'],
    [/^仅展示前 (\d+) 个变更文件/, 'Only the first $1 changed files are shown. Some paths may be missing.'],
    [/^(\d+) 个补丁超过/, '$1 patches omitted due to size or encoding limits.'],
    [/^变更文件上限为 (\d+)/, 'Reached the $1-file limit. Some untracked files were skipped.'],
    [/^仅扫描前 (\d+)/, 'Only the first $1 files were scanned. Some callers may be missing.'],
    [/^工作区有 (\d+)/, 'Unresolved merge conflicts ($1) may affect the graph.'],
    [/^(.+) 插件未能解析全部跨文件引用/, '$1 could not resolve some references across files.'],
    [/^(.+) 插件解析部分文件失败/, '$1 could not parse some files. Showing their diffs only.']
  ];
  for (const [pattern, text] of formats) {
    const hit=pattern.exec(message);
    if (hit) return text.replace('$1',()=>hit[1]);
  }
  return message;
}
function languageButton() {
  return `<button class="locale" data-act="language" title="English / 简体中文" aria-label="English / 简体中文">${icon('globe',15)}${language==='en'?'简体中文':'English'}</button>`;
}
