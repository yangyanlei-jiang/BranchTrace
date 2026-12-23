#nullable enable
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Win32.SafeHandles;

// All Git operations are local and read-only. A separate reader owns each snapshot.
public static class Repository
{
    private const int MiB = 1 << 20, MaxFile = 4 * MiB, MaxChanges = 3000, MaxFiles = 12000;
    private static readonly UTF8Encoding Utf8 = new(false, true);
    private static readonly HashSet<string> Excluded = new(StringComparer.OrdinalIgnoreCase) {
        ".git", ".cache", ".next", ".nuxt", ".venv", ".yarn", "__pycache__", "vendor",
        "node_modules", "venv", "dist", "build", "target", "coverage", "Pods", "DerivedData"
    };

    public static Dictionary<string, object> Snapshot(string input, string? baseRef, bool working, HashSet<string> extensions) =>
        Snapshot(input, baseRef, working, extensions, null);

    public static Dictionary<string, object> Snapshot(string input, string? baseRef, bool working, HashSet<string> extensions, string? source)
    {
        string path = LocalPath(input);
        bool folder = CheckedAttributes(path).HasFlag(FileAttributes.Directory);
        var reader = new Reader(folder ? path : Path.GetDirectoryName(path)!);
        return reader.Load(baseRef, working, extensions, folder ? null : path, source);
    }

    private static string LocalPath(string path)
    {
        if (!Path.IsPathFullyQualified(path) || path.StartsWith(@"\\") || path.StartsWith("//", StringComparison.Ordinal))
            throw new IOException("Choose a project on a local drive.");
        path = Path.GetFullPath(path);
        if (OperatingSystem.IsWindows() && new DriveInfo(Path.GetPathRoot(path)!).DriveType == DriveType.Network)
            throw new IOException("Choose a project on a local drive.");
        return Path.TrimEndingDirectorySeparator(path);
    }

    private sealed class LinkException : IOException
    {
        public LinkException() : base("Choose a local project without symbolic links or junctions.") { }
    }

    private static FileAttributes CheckedAttributes(string path)
    {
        string current = Path.GetPathRoot(path)!;
        var attributes = FileAttributes.Directory;
        foreach (string part in path[current.Length..].Split(Path.DirectorySeparatorChar, StringSplitOptions.RemoveEmptyEntries))
        {
            current = Path.Combine(current, part);
            attributes = File.GetAttributes(current);
            if ((attributes & FileAttributes.ReparsePoint) != 0) throw new LinkException();
        }
        return attributes;
    }

    // Check the handle as well as the path components in case a directory
    // was swapped for a junction between the attribute checks and the open.
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern uint GetFinalPathNameByHandle(SafeFileHandle handle, StringBuilder path, uint length, uint flags);

    private static void CheckHandle(FileStream stream, string expected)
    {
        if (!OperatingSystem.IsWindows()) return;
        var path = new StringBuilder(32768);
        uint size = GetFinalPathNameByHandle(stream.SafeFileHandle, path, (uint)path.Capacity, 0);
        if (size == 0 || size >= path.Capacity || !string.Equals(path.ToString(), @"\\?\" + expected, StringComparison.OrdinalIgnoreCase))
            throw new LinkException();
    }

    private static string WorkingPath(string root, string path)
    {
        if (path.Contains('\\') || path.Contains(':') || path.Split('/').Any(p => p is "" or "." or ".." || p.EndsWith('.') || p.EndsWith(' ')))
            throw new IOException("Invalid worktree path.");
        string full = Path.GetFullPath(path, root);
        if ((CheckedAttributes(full) & (FileAttributes.Directory | FileAttributes.Device)) != 0) throw new IOException("Not a regular file.");
        return full;
    }

    internal static string WorkingFile(string root, string path, bool requireText)
    {
        var full = WorkingPath(LocalPath(root), path);
        using var stream = new FileStream(full, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
        CheckHandle(stream, full);
        if (requireText)
        {
            long size = stream.Length;
            if (size > MaxFile) throw new IOException("File exceeds 4 MiB.");
            byte[] data = new byte[(int)size];
            stream.ReadExactly(data);
            if (data.AsSpan().Contains((byte)0)) throw new IOException("Binary file.");
            Utf8.GetCharCount(data);
        }
        return full;
    }

    private static string GitExecutable()
    {
        // Never rely on Windows' implicit search of the current directory.
        if (!OperatingSystem.IsWindows()) return "/usr/bin/git";
        foreach (var folder in new[] { Environment.SpecialFolder.ProgramFiles, Environment.SpecialFolder.ProgramFilesX86, Environment.SpecialFolder.LocalApplicationData })
        {
            var root = Environment.GetFolderPath(folder);
            if (folder == Environment.SpecialFolder.LocalApplicationData) root = Path.Combine(root, "Programs");
            var exe = Path.Combine(root, "Git", "cmd", "git.exe");
            if (Path.IsPathFullyQualified(exe) && File.Exists(exe)) return exe;
        }
        foreach (string folder in (Environment.GetEnvironmentVariable("PATH") ?? "").Split(Path.PathSeparator))
        {
            string exe = Path.Combine(folder.Trim('"'), "git.exe");
            if (Path.IsPathFullyQualified(exe) && !exe.StartsWith(@"\\") && !exe.StartsWith("//", StringComparison.Ordinal) && File.Exists(exe))
                return exe;
        }
        throw new FileNotFoundException("Install Git for Windows and restart BranchTrace.");
    }

    private sealed class Entry(string path, string status, string oid = "")
    {
        public readonly string Path = path, Oid = oid, Status = status;
        public string Patch = "", Content = "";
        public List<string> Scopes = new();
        public string? Note, Skip, OldPath;
        public long? Bytes;
        public int Plus, Minus;
        public bool Changed => Status != " ";
        public Dictionary<string, object> Json()
        {
            var item = new Dictionary<string, object> {
                // A conflicted deletion still needs the pre-deletion source view.
                ["path"] = Path, ["status"] = Status != "D" && Scopes.Contains("conflict") ? "U" : Status, ["changed"] = Changed,
                ["additions"] = Plus, ["deletions"] = Minus, ["patch"] = Patch, ["content"] = Content
            };
            if (Changed) item["scopes"] = Scopes;
            if (OldPath != null) item["oldPath"] = OldPath;
            if (Note != null) item["note"] = Note;
            return item;
        }

        public void Omit(string reason, string? note = null)
        {
            Skip = reason;
            Note ??= note ?? (reason == "encoding" ? "二进制文件或非 UTF-8 文本" : "文件过大、无法读取或已达到扫描上限");
        }

        public void Decode(ReadOnlySpan<byte> data)
        {
            if (data.Contains((byte)0)) { Omit("encoding"); return; }
            try { Content = Utf8.GetString(data); }
            catch (DecoderFallbackException) { Omit("encoding"); }
        }
    }

    private sealed class Reader(string directory)
    {
        private string root = directory;
        private readonly string executable = GitExecutable();
        private readonly List<string> options = new() {
            "--no-pager", "--no-optional-locks", "--no-replace-objects",
            "-c", "core.hooksPath=" + (OperatingSystem.IsWindows() ? "NUL" : "/dev/null"),
            "-c", "core.fsmonitor=false", "-c", "core.quotePath=false", "-c", "core.bigFileThreshold=8m",
            "-c", "diff.submodule=short", "-c", "diff.relative=false", "-c", "protocol.allow=never"
        };
        private readonly List<Entry> files = new();
        private readonly List<string> warnings = new();
        private int patchBudget = 32 * MiB;

        private static async Task Feed(Process process, string? input)
        {
            using var writer = process.StandardInput;
            if (input != null) await writer.WriteAsync(input).ConfigureAwait(false);
        }

        private static readonly string[] ExcludesQuery = ["config", "--path", "--get", "core.excludesFile"];

        private byte[] Git(string[] args, bool optional = false, string? input = null, int limit = 96 * MiB)
        {
            var start = new ProcessStartInfo(executable) {
                WorkingDirectory = root, UseShellExecute = false, CreateNoWindow = true,
                RedirectStandardOutput = true, RedirectStandardError = true, RedirectStandardInput = true,
                StandardInputEncoding = Utf8
            };
            foreach (string arg in options.Concat(args)) start.ArgumentList.Add(arg);
            start.Environment.Clear();
            foreach (var key in new[] { "SystemRoot", "WINDIR", "TEMP", "TMP", "USERPROFILE", "HOME", "XDG_CONFIG_HOME" })
                if (Environment.GetEnvironmentVariable(key) is string value) start.Environment[key] = value;
            start.Environment["PATH"] = Path.GetDirectoryName(executable) + Path.PathSeparator + Environment.SystemDirectory;
            start.Environment["LC_ALL"] = "C";
            // Read the user's config only to resolve the excludes file, never for the diff.
            if (!args.SequenceEqual(ExcludesQuery))
                start.Environment["GIT_CONFIG_GLOBAL"] = OperatingSystem.IsWindows() ? "NUL" : "/dev/null";
            else if (Environment.GetEnvironmentVariable("GIT_CONFIG_GLOBAL") is string global)
                start.Environment["GIT_CONFIG_GLOBAL"] = global;
            start.Environment["GIT_CONFIG_NOSYSTEM"] = "1";
            start.Environment["GIT_NO_LAZY_FETCH"] = "1";
            start.Environment["GIT_ALLOW_PROTOCOL"] = "";
            start.Environment["GIT_TERMINAL_PROMPT"] = "0";

            using var process = Process.Start(start) ?? throw new IOException("Could not start Git for Windows.");
            void Stop()
            {
                try { if (!process.HasExited) process.Kill(entireProcessTree: true); }
                catch (InvalidOperationException) { }
            }
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(25));
            using var registration = timeout.Token.Register(Stop);
            var errors = process.StandardError.BaseStream.CopyToAsync(Stream.Null);
            var writer = Feed(process, input);
            using var result = new MemoryStream();
            var buffer = new byte[65536];
            int count;
            while ((count = process.StandardOutput.BaseStream.Read(buffer)) > 0)
            {
                if (result.Length + count > limit)
                {
                    Stop();
                    process.WaitForExit();
                    throw new OverflowException("Git output exceeded the read limit.");
                }
                result.Write(buffer, 0, count);
            }
            process.WaitForExit();
            if (timeout.IsCancellationRequested) throw new TimeoutException("Git timed out. Try a smaller comparison.");
            Task.WhenAll(writer, errors).GetAwaiter().GetResult();
            if (optional && process.ExitCode == 1) return [];
            if (process.ExitCode != 0) throw new IOException($"Git {args[0]} failed. Check the local repository and its permissions.");
            return result.ToArray();
        }

        private string Line(params string[] args) => Utf8.GetString(Git(args)).TrimEnd('\r', '\n');
        private string Maybe(params string[] args) => Utf8.GetString(Git(args, optional: true)).TrimEnd('\r', '\n');

        public Dictionary<string, object> Load(string? baseRef, bool working, HashSet<string> extensions, string? focus, string? source)
        {
            root = LocalPath(Line("rev-parse", "--show-toplevel"));
            CheckedAttributes(root);
            try
            {
                string excludes = Maybe(ExcludesQuery);
                if (excludes.Length > 0) options.AddRange(["-c", "core.excludesFile=" + excludes]);
            }
            catch (IOException) { /* Keep Git's standard ignore files if user config is unreadable. */ }
            var filters = Git(["config", "-z", "--name-only", "--get-regexp", @"^filter\..*\.(process|clean|required)$"],
                              optional: true, limit: 32768);
            foreach (string key in Utf8.GetString(filters).Split('\0', StringSplitOptions.RemoveEmptyEntries).Distinct())
            {
                if (key.Contains('=')) throw new IOException("Cannot safely disable Git filters.");
                options.Add("-c");
                options.Add(key + (key.EndsWith(".required", StringComparison.Ordinal) ? "=false" : "="));
            }

            string head = Maybe("rev-parse", "--verify", "-q", "HEAD^{commit}");
            string branch = Maybe("symbolic-ref", "--quiet", "--short", "HEAD");
            var ids = new Dictionary<string, string>(StringComparer.Ordinal) { ["HEAD"] = head };
            string remoteDefault = "";
            foreach (var row in Line("for-each-ref", "--format=%(refname)%09%(objectname)%09%(symref)", "refs/heads", "refs/remotes").Split('\n'))
            {
                var parts = row.TrimEnd('\r').Split('\t');
                if (parts.Length != 3) continue;
                if (parts[0] == "refs/remotes/origin/HEAD" && parts[2].StartsWith("refs/remotes/", StringComparison.Ordinal))
                    remoteDefault = parts[2]["refs/remotes/".Length..];
                if (parts[2] != "") continue;
                string name = parts[0].StartsWith("refs/heads/", StringComparison.Ordinal) ? parts[0]["refs/heads/".Length..] : parts[0]["refs/remotes/".Length..];
                if (!ids.TryAdd(name, parts[1])) ids[parts[0]] = parts[1];
            }
            if (head != "")
            {
                string parent = Maybe("rev-parse", "--verify", "-q", head + "~1");
                if (parent != "") ids["HEAD~1"] = parent;
            }
            else
            {
                ids.Clear();
                ids["HEAD"] = "";
            }
            var main = new[] { remoteDefault, "main", "origin/main", "master", "origin/master", "develop", "origin/develop", "trunk" }
                .FirstOrDefault(ids.ContainsKey);
            var auto = main != null && main != branch && main != "origin/" + branch ? main : ids.ContainsKey("HEAD~1") ? "HEAD~1" : "HEAD";
            var current = ids.TryGetValue(branch, out var checkedOut) && checkedOut == head ? branch : "HEAD";
            source ??= current;
            if (!ids.TryGetValue(source, out string? left)) throw new IOException("分析分支已不存在，请重新选择分支。");
            var selected = head == "" ? "HEAD" : baseRef ?? auto;
            if (!ids.TryGetValue(selected, out string? target)) throw new IOException("比较基准已不存在，请重新选择仓库或基准分支。");

            // Two refs can point at the same commit. Only the checked-out ref owns local edits.
            bool canIncludeWorking = source == current || source == "HEAD";
            bool includeWorking = working && canIncludeWorking;

            // Only immutable IDs obtained from Git are used in revision arguments.
            string ancestor;
            if (left == "")
            {
                ancestor = Line("hash-object", "-t", "tree", "--stdin");
                warnings.Add("当前分支还没有提交，使用空目录作为比较基准。");
            }
            else if (target == left) ancestor = target;
            else if ((ancestor = Maybe("merge-base", left, target)) == "")
                throw new IOException("两个分支没有可用的共同祖先，请选择其他基准或检查浅克隆历史。");
            if (includeWorking || left != "")
            {
                string? revision = includeWorking ? null : left;
                Changes(ancestor, revision);
                if (includeWorking)
                {
                    Untracked();
                    AddScopes(ancestor, left);
                }
                else
                {
                    foreach (var file in files) file.Scopes.Add("committed");
                }
                if (files.Count != 0)
                {
                    Context(revision, extensions);
                    var ignored = IgnoredPaths();
                    files.RemoveAll(f => ignored.Contains(f.Path));
                    if (files.Any(f => f.Changed)) Contents(includeWorking);
                }
            }
            var result = new Dictionary<string, object> {
                ["root"] = root.Replace('\\', '/'), ["name"] = Path.GetFileName(root),
                ["branch"] = branch == "" ? head[..Math.Min(8, head.Length)] : branch,
                ["source"] = source, ["head"] = left[..Math.Min(8, left.Length)],
                ["mergeBase"] = left == "" ? "" : ancestor[..8], ["base"] = selected,
                ["refs"] = ids.Keys.Order(StringComparer.Ordinal).ToArray(), ["includeWorking"] = includeWorking,
                ["canIncludeWorking"] = canIncludeWorking, ["workingPreference"] = working,
                ["baseAhead"] = left != "" && left == ancestor && target != ancestor,
                ["warnings"] = warnings,
                ["files"] = files.Where(f => f.Changed || f.Content.Length > 0).Select(f => f.Json()).ToList(),
                ["skipped"] = files.Where(f => f.Skip != null).Select(f => new { path = f.Path, reason = f.Skip, changed = f.Changed, bytes = f.Bytes }).ToArray()
            };
            if (focus != null) result["focusPath"] = Path.GetRelativePath(root, focus).Replace('\\', '/');
            return result;
        }

        private static readonly string[] Diff = ["diff", "--no-ext-diff", "--no-textconv", "--no-color",
                                                 "--ignore-submodules=dirty", "-M", "-l250"];

        // Use NUL-delimited names, never parse paths from human-readable diff headers.
        private void Changes(string ancestor, string? head)
        {
            string[] flags = [.. Diff, "--raw", "--no-abbrev", "--numstat", "-z", "-C", "--find-copies-harder",
                              "--src-prefix=a/", "--dst-prefix=b/"];
            string[] revisions = head == null ? [ancestor, "--"] : [ancestor, head, "--"];
            byte[] data;
            try { data = Git([.. flags, "--patch", "--unified=3", .. revisions]); }
            catch (OverflowException)
            {
                warnings.Add("Git 输出超过 96 MiB，已保留文件和行数统计，省略补丁。");
                data = Git([.. flags, .. revisions]);
            }
            if (data.Length == 0) return;
            int split = data.AsSpan().IndexOf("\0\0"u8);
            var records = Utf8.GetString(data, 0, split < 0 ? data.Length : split).Split('\0', StringSplitOptions.RemoveEmptyEntries);
            int pos = 0;
            string Next() => pos < records.Length ? records[pos++] : throw new InvalidDataException("Incomplete Git diff.");
            while (pos < records.Length && records[pos][0] == ':')
            {
                var raw = Next()[1..].Split(' ');
                if (raw.Length != 5) throw new InvalidDataException("Unexpected Git file status.");
                var status = raw[4][..1];
                string? oldPath = status is "R" or "C" ? Next() : null;
                var entry = new Entry(Next(), status, raw[status == "D" ? 2 : 3]) { OldPath = oldPath };
                switch (raw[status == "D" ? 0 : 1])
                {
                    case "120000": entry.Omit("link", "符号链接，仅展示链接本身"); break;
                    case "160000": entry.Note = "Git 子模块"; break;
                }
                files.Add(entry);
            }
            if (files.Count > MaxChanges)
            {
                files.RemoveRange(MaxChanges, files.Count - MaxChanges);
                warnings.Add($"仅展示前 {MaxChanges} 个变更文件，部分链路可能缺失。");
            }
            int offset = split + 2, omitted = 0;
            foreach (var entry in files)
            {
                var stats = Next().Split('\t', 3);
                if (stats.Length != 3) throw new InvalidDataException("Unexpected Git file statistics.");
                if (stats[2] == "") { Next(); stats[2] = Next(); }
                if (stats[2] != entry.Path) throw new InvalidDataException("Git file statistics did not match the file list.");
                if (stats[0] == "-" && entry.Note == null) entry.Omit("encoding", "二进制文件或超过 8 MiB 的文件");
                int.TryParse(stats[0], out entry.Plus);
                int.TryParse(stats[1], out entry.Minus);
                if (split < 0) { entry.Skip ??= "patch"; continue; }
                int begin = offset;
                // A file type change produces separate removal and addition patches.
                for (int j = 0; j < (entry.Status == "T" ? 2 : 1); j++)
                {
                    int next = data.AsSpan(offset).IndexOf("\ndiff --git "u8);
                    offset = next < 0 ? data.Length : offset + next + 1;
                }
                int length = offset - begin;
                bool fits = length > 0 && length <= Math.Min(MaxFile, patchBudget);
                if (fits)
                {
                    try { entry.Patch = Utf8.GetString(data, begin, length); patchBudget -= length; continue; }
                    catch (DecoderFallbackException) { }
                }
                if (entry.Note == null) entry.Omit(fits ? "encoding" : "patch", "补丁过大或不是 UTF-8，已省略");
                omitted++;
            }
            if (omitted > 0) warnings.Add($"{omitted} 个补丁超过 4 MiB、总计 32 MiB 或编码异常，已省略。");
        }

        // The aggregate patch can span several renames. Follow those from the
        // final path backwards, or from the original path forwards for deletions.
        private sealed class Layer(string scope)
        {
            public readonly string Scope = scope;
            public readonly Dictionary<string, string> Forward = new(), Backward = new();
        }

        private Layer ReadLayer(string scope, HashSet<string> conflicts, params string[] revisions)
        {
            var layer = new Layer(scope);
            var fields = Line([.. Diff, "--name-status", "-z", .. revisions, "--"]).Split('\0', StringSplitOptions.RemoveEmptyEntries);
            int index = 0;
            string Next() => index < fields.Length ? fields[index++] : throw new InvalidDataException("Incomplete Git status.");
            while (index < fields.Length)
            {
                char kind = Next()[0];
                string? old = kind is 'R' or 'C' ? Next() : null;
                string path = Next();
                if (kind == 'U') conflicts.Add(path);
                // A copy has its own history. Do not inherit edits to its source.
                string previous = kind == 'R' ? old! : path;
                layer.Forward[previous] = path;
                layer.Backward[path] = previous;
            }
            return layer;
        }

        private void AddScopes(string ancestor, string tip)
        {
            var conflicts = new HashSet<string>();
            var layers = new List<Layer>();
            try
            {
                var staged = ReadLayer("staged", conflicts, "--cached", tip == "" ? ancestor : tip);
                if (files.Any(file => file.Status != "?"))
                {
                    if (tip != "" && tip != ancestor) layers.Add(ReadLayer("committed", conflicts, ancestor, tip));
                    layers.Add(staged);
                    layers.Add(ReadLayer("working", conflicts));
                }
            }
            catch (Exception e) when (e is IOException or InvalidDataException or DecoderFallbackException or OverflowException or TimeoutException)
            {
                layers.Clear();
                warnings.Add("未能读取部分文件的改动位置，仍可查看整体差异。");
            }

            // An unresolved index may have the same content as the base.
            if (conflicts.Count > 0)
            {
                var known = files.Select(f => f.Path).ToHashSet();
                foreach (string path in conflicts.Order(StringComparer.Ordinal))
                    if (files.Count < MaxChanges && known.Add(path)) files.Add(new Entry(path, "U"));
            }
            foreach (var file in files)
            {
                if (conflicts.Contains(file.Path)) { file.Scopes = ["conflict"]; continue; }
                if (file.Status == "?") { file.Scopes.Add("working"); continue; }
                string path = file.Path;
                bool deleted = file.Status == "D";
                for (int i = 0; i < layers.Count; i++)
                {
                    var layer = deleted ? layers[i] : layers[^(i + 1)];
                    var paths = deleted ? layer.Forward : layer.Backward;
                    if (!paths.TryGetValue(path, out var next)) continue;
                    file.Scopes.Add(layer.Scope);
                    path = next;
                }
                if (!deleted) file.Scopes.Reverse();
            }
        }

        private HashSet<string> IgnoredPaths()
        {
            // ./ protects literal names starting with pathspec magic (:).
            string paths = string.Concat(files.Select(f => "./" + f.Path + "\0"));
            try
            {
                var output = Git(["check-ignore", "--no-index", "-z", "--stdin"], optional: true, input: paths);
                return Utf8.GetString(output).Split('\0', StringSplitOptions.RemoveEmptyEntries)
                    .Select(path => path[2..]).ToHashSet(StringComparer.Ordinal);
            }
            catch (IOException)
            {
                // Another revision can contain paths below a current symlink or submodule.
                return Line("ls-files", "--cached", "--ignored", "--exclude-standard", "-z")
                    .Split('\0', StringSplitOptions.RemoveEmptyEntries).ToHashSet(StringComparer.Ordinal);
            }
        }

        private static bool Eligible(string path) => path.Split('/').All(p => p is not ("" or "." or "..") && !Excluded.Contains(p));

        private void Untracked()
        {
            var known = files.Select(f => f.Path).ToHashSet();
            bool duplicate = false;
            foreach (string path in Line("ls-files", "--others", "--exclude-standard", "-z", "--").Split('\0'))
            {
                if (!Eligible(path)) continue;
                if (!known.Add(path)) { duplicate = true; continue; }
                if (files.Count >= MaxChanges)
                {
                    warnings.Add($"变更文件上限为 {MaxChanges}，已跳过多余的未跟踪文件。");
                    break;
                }
                files.Add(new Entry(path, "?"));
            }
            if (duplicate) warnings.Add("有已从暂存区移除又在本地新增的同名文件，仅显示已跟踪部分。");
        }

        private void Context(string? head, HashSet<string> extensions)
        {
            var tree = head == null ? Line("ls-files", "--stage", "-z", "--") : Line("ls-tree", "-rz", "--full-tree", head);
            var known = files.Select(f => f.Path).ToHashSet();
            var conflicts = new HashSet<string>();
            bool limited = false;
            foreach (string row in tree.Split('\0'))
            {
                int tab = row.IndexOf('\t');
                if (tab <= 0) continue;
                string path = row[(tab + 1)..];
                if (head == null && row[tab - 1] != '0') { conflicts.Add(path); continue; }
                if (limited || !row.StartsWith("100", StringComparison.Ordinal) || !extensions.Contains(Path.GetExtension(path).TrimStart('.').ToLowerInvariant()) ||
                    !Eligible(path) || path.EndsWith(".min.js", StringComparison.OrdinalIgnoreCase) || path.EndsWith(".d.ts", StringComparison.OrdinalIgnoreCase) ||
                    !known.Add(path)) continue;
                if (files.Count >= MaxFiles)
                {
                    warnings.Add($"仅扫描前 {MaxFiles} 个文件，部分入口或调用可能缺失。");
                    limited = true;
                    continue;
                }
                files.Add(new Entry(path, " ", head == null ? "" : row[..tab].Split(' ')[2]));
            }
            if (conflicts.Count == 0) return;
            foreach (var file in files) if (conflicts.Contains(file.Path)) file.Scopes = ["conflict"];
            warnings.Add($"工作区有 {conflicts.Count} 个未解决的合并冲突，调用链可能不完整。");
        }

        private void Contents(bool working)
        {
            var objects = new Dictionary<string, List<Entry>>();
            foreach (var file in files)
            {
                if (file.Note != null && file.Skip is not ("encoding" or "patch")) continue;
                if (working && file.Status != "D")
                {
                    try { ReadLocal(file); }
                    catch (LinkException) { file.Omit("link"); }
                    catch (Exception e) when (e is IOException or UnauthorizedAccessException or ArgumentException) { file.Omit("io"); }
                    if (file.Status == "?" && file.Skip == null) AddedPatch(file);
                }
                else
                {
                    if (!objects.TryGetValue(file.Oid, out var list)) objects[file.Oid] = list = new List<Entry>();
                    list.Add(file);
                }
            }
            if (objects.Count > 0) ReadBlobs(objects);
        }

        private void ReadLocal(Entry entry)
        {
            string path = WorkingPath(root, entry.Path);
            using var stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            CheckHandle(stream, path);
            long size = stream.Length;
            entry.Bytes = size;
            if (size > MaxFile) { entry.Omit("size"); return; }
            if (entry.Skip == "encoding") return;
            byte[] data = new byte[(int)size];
            stream.ReadExactly(data);
            entry.Decode(data);
        }

        private void AddedPatch(Entry file)
        {
            var text = file.Content;
            if (text.Length == 0) { file.Note = "空文件"; return; }
            bool terminated = text.EndsWith('\n');
            file.Plus = text.AsSpan().Count('\n') + (terminated ? 0 : 1);
            var path = file.Path.Replace("\n", "\\n");
            string header = $"diff --git a/{path} b/{path}\nnew file mode 100644\n--- /dev/null\n+++ b/{path}\n@@ -0,0 +1,{file.Plus} @@\n";
            string suffix = terminated ? "" : "\n\\ No newline at end of file\n";
            int size = Utf8.GetByteCount(header) + Utf8.GetByteCount(text) + file.Plus + suffix.Length;
            if (size > Math.Min(MaxFile, patchBudget)) { file.Omit("patch", "补丁超过展示上限"); return; }
            var patch = new StringBuilder(header, size);
            for (int i = 0; i < text.Length; i++)
            {
                if (i == 0 || text[i - 1] == '\n') patch.Append('+');
                patch.Append(text[i]);
            }
            file.Patch = patch.Append(suffix).ToString();
            patchBudget -= size;
        }

        // Size-check object IDs first, then read bounded batches without imposing
        // an aggregate limit on the source retained for analysis.
        private void ReadBlobs(Dictionary<string, List<Entry>> objects)
        {
            byte[] Batch(string mode, IEnumerable<string> keys) => Git(["cat-file", mode], input: string.Join('\n', keys) + "\n");
            var sizes = Utf8.GetString(Batch("--batch-check", objects.Keys)).Split('\n');
            var keys = new List<string>();
            int index = 0, bytes = 0;
            void Flush()
            {
                if (keys.Count == 0) return;
                var data = Batch("--batch", keys);
                int offset = 0;
                foreach (string key in keys)
                {
                    int end = Array.IndexOf(data, (byte)'\n', offset);
                    if (end < 0) throw new InvalidDataException("Incomplete Git blob header.");
                    var info = Utf8.GetString(data, offset, end - offset).Split(' ');
                    offset = end + 1;
                    if (info.Length != 3 || info[0] != key || info[1] != "blob" || !int.TryParse(info[2], out int length) ||
                        length < 0 || length > MaxFile || offset + length >= data.Length)
                        throw new InvalidDataException("Unexpected Git blob.");
                    foreach (var f in objects[key]) if (f.Skip != "encoding") f.Decode(data.AsSpan(offset, length));
                    offset += length + 1;
                }
                keys.Clear();
                bytes = 0;
            }
            foreach (var (key, entries) in objects)
            {
                var info = sizes[index++].Split(' ');
                if (info.Length != 3 || info[0] != key || info[1] != "blob" || !long.TryParse(info[2], out long size) || size < 0)
                {
                    foreach (var f in entries) f.Omit("io");
                    continue;
                }
                foreach (var f in entries)
                {
                    f.Bytes = size;
                    if (size > MaxFile) f.Omit("size");
                }
                if (size > MaxFile || entries.All(f => f.Skip == "encoding")) continue;
                if (bytes + size > 16 * MiB) Flush();
                keys.Add(key);
                bytes += (int)size;
            }
            Flush();
        }
    }
}
