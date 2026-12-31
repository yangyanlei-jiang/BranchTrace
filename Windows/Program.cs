using System.Diagnostics;
using System.Reflection;
using System.Text;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace BranchTrace;

internal static class Program
{
    [STAThread]
    static void Main(string[] args)
    {
        ApplicationConfiguration.Initialize();
        Application.Run(new MainWindow(args.Length == 1 ? args[0] : null));
    }
}

internal sealed partial class MainWindow : Form
{
    const string Origin = "https://branchtrace.invalid/";
    const string Page = Origin + "index.html";
    static readonly string DataDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "BranchTrace");
    static readonly string Preferences = Path.Combine(DataDir, "preferences.json");
    static readonly string Version = Assembly.GetExecutingAssembly().GetName().Version!.ToString(3);
    readonly WebView2 view = new() { Dock = DockStyle.Fill };
    readonly Dictionary<string, byte[]> assets = new();
    readonly HashSet<string> extensions = new(StringComparer.OrdinalIgnoreCase);
    HashSet<string> paths = new();
    string[] recent = [];
    Dictionary<string, string> preferences = new();
    string language = "en", engine = "";
    string? root, pending;
    bool ready, workerBusy = true, reading, codexBusy;
    FormWindowState previousState;
    Rectangle previousBounds;
    TaskCompletionSource? delivered;
    int sequence;
    bool gitBusy, gitEnabled;
    string? trustedRoot;
    bool CanLoad => !Updates.Installing && !gitBusy && ready && !reading && !workerBusy && extensions.Count != 0;
    string Local(string en, string zh) => language == "zh" ? zh : en;

    internal MainWindow(string? input)
    {
        Text = "BranchTrace";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        StartPosition = FormStartPosition.CenterScreen;
        MinimumSize = new Size(940, 570);
        var area = Screen.PrimaryScreen!.WorkingArea;
        Size = new Size(Math.Min(1490, area.Width - 46), Math.Min(945, area.Height - 78));
        Controls.Add(view);
        pending = input != null && !Path.IsPathRooted(input) ? Path.GetFullPath(input) : input;
        try
        {
            using var prefs = JsonDocument.Parse(File.ReadAllText(Preferences));
            var data = prefs.RootElement;
            language = Field(data, "language") == "zh" ? "zh" : "en";
            editorPath = Field(data, "editorPath");
            if (data.TryGetProperty("recent", out var list) && list.ValueKind == JsonValueKind.Array)
                recent = list.EnumerateArray().Where(x => x.ValueKind == JsonValueKind.String)
                    .Select(x => x.GetString()!).Where(LocalPath).Take(6).ToArray();
            if (data.TryGetProperty("preferences", out var saved) && saved.ValueKind == JsonValueKind.Object)
                preferences = saved.Deserialize<Dictionary<string, string>>() ?? new();
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or JsonException or InvalidOperationException) { }
    }

    void SavePreferences()
    {
        try { File.WriteAllText(Preferences, JsonSerializer.Serialize(new { language, recent, editorPath, preferences })); }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { }
    }

    // Only the bundled app.js gets this adapter. Commands never accept a project
    // path supplied by JavaScript. A dropped File is resolved by WebView2.
    const string Adapter = """
        'use strict';
        (() => {
          const host = window.chrome.webview;
          window.webkit = { messageHandlers: { branchtrace: { postMessage: message => host.postMessage(message) } } };
          host.addEventListener('message', ({data}) => {
            window.hostEvent(data.event, data.payload);
            if (data.sequence) host.postMessage({action:'delivered', sequence:data.sequence});
          });
          document.addEventListener('dragover', e => {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
          });
          document.addEventListener('drop', e => {
            e.preventDefault();
            const files = e.dataTransfer.files;
            if (files.length === 1) host.postMessageWithAdditionalObjects({action:'drop'}, files);
          });
          document.addEventListener('keydown', e => {
            if (e.altKey || e.metaKey || e.repeat) return;
            const key = e.key.toLowerCase();
            const command = e.ctrlKey ? {',':'settings',o:e.shiftKey?'chooseFile':'choose',r:'refresh',f:'search',0:'home'}[key]
                                      : {f1:'help',f11:'full'}[key];
            if (!command) return;
            e.preventDefault();
            if (command === 'chooseFile') host.postMessage({action:command});
            else window.hostEvent(command);
          });
        })();
        """;

    void ReadAssets()
    {
        var web = Path.Combine(AppContext.BaseDirectory, "Web");
        foreach (var path in Directory.EnumerateFiles(web, "*.js")
            .Append(Path.Combine(web, "index.html")).Append(Path.Combine(web, "style.css")))
        {
            var name = Path.GetFileName(path);
            assets[Origin + name] = name == "app.js"
                ? Encoding.UTF8.GetBytes(Adapter + "\n" + File.ReadAllText(path)) : File.ReadAllBytes(path);
        }
        string[] core = ["analyzer.js", "changes.js", "constant-declarations.js", "constant-imports.js", "constants.js"];
        var scripts = core.Select(name => Path.Combine(web, name))
            .Concat(Directory.EnumerateFiles(Path.Combine(web, "plugins"), "*.js").Order(StringComparer.Ordinal));
        engine = string.Join("\n;\n", scripts.Select(path => File.ReadAllText(path)));
    }

    protected override async void OnShown(EventArgs e)
    {
        base.OnShown(e);
        try
        {
            ReadAssets();
            Directory.CreateDirectory(DataDir);
            var env = await CoreWebView2Environment.CreateAsync(userDataFolder: Path.Combine(DataDir, "WebView2"));
            if (IsDisposed) return;
            await view.EnsureCoreWebView2Async(env);
            if (IsDisposed) return;
            var core = view.CoreWebView2;
            var settings = core.Settings;
            settings.AreHostObjectsAllowed = settings.AreDevToolsEnabled = settings.AreDefaultContextMenusEnabled = false;
            settings.AreBrowserAcceleratorKeysEnabled = settings.AreDefaultScriptDialogsEnabled = false;
            settings.IsStatusBarEnabled = settings.IsZoomControlEnabled = false;
            settings.IsPasswordAutosaveEnabled = settings.IsGeneralAutofillEnabled = false;
            core.NavigationStarting += (_, nav) => nav.Cancel = ready || nav.Uri != Page;
            core.FrameNavigationStarting += (_, nav) => nav.Cancel = true;
            core.NewWindowRequested += (_, request) => request.Handled = true;
            core.PermissionRequested += (_, request) => request.State = CoreWebView2PermissionState.Deny;
            core.DownloadStarting += (_, request) => request.Cancel = true;
            core.LaunchingExternalUriScheme += (_, request) => request.Cancel = true;

            // No local file URLs, HTTP server or untrusted paths. Reject all
            // resource requests outside the exact set of bundled static files.
            core.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All, CoreWebView2WebResourceRequestSourceKinds.All);
            core.WebResourceRequested += (_, request) =>
            {
                string url = request.Request.Uri;
                if (url.StartsWith("blob:" + Origin, StringComparison.Ordinal)) return;
                if (request.Request.Method != "GET" || !assets.TryGetValue(url, out var bytes))
                {
                    request.Response = env.CreateWebResourceResponse(null, 403, "Forbidden", "");
                    return;
                }
                var mime = url == Page ? "text/html" : url.EndsWith(".css") ? "text/css" : "text/javascript";
                request.Response = env.CreateWebResourceResponse(new MemoryStream(bytes, false), 200, "OK",
                    $"Content-Type: {mime}; charset=utf-8\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff");
            };
            core.WebMessageReceived += Receive;
            core.Navigate(Page);
        }
        catch (Exception ex)
        {
            if (IsDisposed) return;
            MessageBox.Show(this, Local("Unable to start BranchTrace. Check the extracted files and Microsoft Edge WebView2 Runtime.",
                "无法启动 BranchTrace。请检查压缩包是否完整解压，并确认已安装 Microsoft Edge WebView2 运行时。") + "\n" + ex.Message,
                Text, MessageBoxButtons.OK, MessageBoxIcon.Error);
            Close();
        }
    }

    static string? Field(JsonElement message, string key) =>
        message.TryGetProperty(key, out var value) && value.ValueKind == JsonValueKind.String ? value.GetString() : null;

    void Emit(string name, object? payload = null)
    {
        if (!IsDisposed && view.CoreWebView2.Source == Page)
            view.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(new { @event = name, payload }));
    }

    void Receive(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        if (IsDisposed || e.Source != Page || view.CoreWebView2.Source != Page) return;
        try
        {
            using var document = JsonDocument.Parse(e.WebMessageAsJson);
            var message = document.RootElement;
            if (message.ValueKind != JsonValueKind.Object) return;
            var action = Field(message, "action");
            message.TryGetProperty("value", out var value);
            switch (action)
            {
                case "codex":
                    var aiRequest = message.Clone();
                    BeginInvoke(() => Codex(aiRequest));
                    break;
                case "workbench":
                    var copy = message.Clone();
                    BeginInvoke(() => Workbench(copy));
                    break;
                case "ready" when !ready:
                    ready = true;
                    if (preferences.GetValueOrDefault("reopen") != "off")
                        pending ??= recent.FirstOrDefault(path => {
                            string marker = Path.Combine(path, ".git");
                            return Directory.Exists(marker) || File.Exists(marker);
                        });
                    Emit("init", new { engine, language, recent, preferences, opening = pending != null, platform = "windows", version = Version });
                    break;
                case "extensions" when message.TryGetProperty("names", out var names) && names.ValueKind == JsonValueKind.Array:
                    extensions.Clear();
                    foreach (var ext in names.EnumerateArray())
                        if (ext.ValueKind == JsonValueKind.String && ext.GetString() is { Length: > 0 and <= 32 } name &&
                            name.All(char.IsAsciiLetterOrDigit)) extensions.Add(name);
                    OpenPending();
                    break;
                case "busy" when value.ValueKind is JsonValueKind.True or JsonValueKind.False:
                    workerBusy = value.GetBoolean();
                    OpenPending();
                    break;
                case "delivered" when message.TryGetProperty("sequence", out var id) && id.TryGetInt32(out var seq) && seq == sequence:
                    delivered?.TrySetResult();
                    break;
                case "drop" when e.AdditionalObjects is [CoreWebView2File file]:
                    pending = file.Path;
                    OpenPending();
                    break;
                case "choose" or "chooseFile" when CanLoad:
                    // Return from WebView2's callback before starting a modal loop.
                    BeginInvoke(() => Choose(action == "chooseFile"));
                    break;
                case "recent" when message.TryGetProperty("index", out var index) && index.TryGetInt32(out int i) && i >= 0 && i < recent.Length:
                    LoadProject(recent[i]);
                    break;
                case "clear":
                    recent = [];
                    SavePreferences();
                    Emit("recent", recent);
                    break;
                case "refresh" when root != null && message.TryGetProperty("working", out var working):
                    LoadProject(root, Field(message, "base"), working.GetBoolean(), Field(message, "source"));
                    break;
                case "preferences" when value.ValueKind == JsonValueKind.Object:
                    if (value.GetRawText().Length > 8192 || value.EnumerateObject().Any(p =>
                        p.Name.Length > 32 || p.Value.ValueKind != JsonValueKind.String || p.Value.GetString()!.Length > 80)) break;
                    preferences = value.Deserialize<Dictionary<string, string>>()!;
                    SavePreferences();
                    break;
                case "language" when Field(message, "value") is "zh" or "en":
                    language = value.GetString()!;
                    SavePreferences();
                    break;
                case "fullscreen": SetFullScreen(value.GetBoolean()); break;
                case "updates": Updates.Check(payload => Emit("update", payload)); break;
                case "installUpdate":
                    if (!CanLoad) Emit("update", new { phase = "failed", reason = "busy" });
                    else Updates.Install(this, Field(message, "version"), payload => Emit("update", payload), OpenPending);
                    break;
                case "cancelUpdate": Updates.Cancel(); break;
                case "releasePage":
                    Process.Start(new ProcessStartInfo("https://github.com/yangyanlei-jiang/BranchTrace/releases/latest") { UseShellExecute = true });
                    break;
                case "editorSettings": BeginInvoke(() => ConfigureEditor()); break;
                case "openEditor" when CanLoad && root is string directory && Field(message, "path") is string source &&
                                       paths.Contains(source) && message.TryGetProperty("line", out var pos) &&
                                       pos.TryGetInt32(out int line) && line > 0:
                    BeginInvoke(() => OpenEditor(directory, source, line));
                    break;
                case "copy":
                    bool isCode = message.TryGetProperty("code", out var flag) && flag.ValueKind == JsonValueKind.True;
                    string copyResult = isCode ? "copyCodeResult" : "copyResult";
                    if (Field(message, "value") is not { Length: > 0 } text || text.Length > (isCode ? 8 * 1024 * 1024 : 8191))
                    {
                        Emit(copyResult, false);
                        break;
                    }
                    try
                    {
                        Clipboard.SetText(text);
                        Emit(copyResult, true);
                    }
                    catch (System.Runtime.InteropServices.ExternalException) { Emit(copyResult, false); }
                    break;
                case "reveal" when Field(message, "path") is string path && root != null && paths.Contains(path):
                    Reveal(root, path);
                    break;
            }
        }
        catch (Exception ex) when (ex is JsonException or InvalidOperationException or ArgumentException) { }
        catch (Exception ex) { Emit("error", ex.Message); }
    }

    void Choose(bool file)
    {
        if (!CanLoad) return;
        var title = Local("Choose a trusted local Git project", "选择可信的本地 Git 项目");
        if (file)
        {
            using var picker = new OpenFileDialog { Title = title, InitialDirectory = root ?? "", RestoreDirectory = true };
            if (picker.ShowDialog(this) == DialogResult.OK) LoadProject(picker.FileName);
        }
        else
        {
            using var picker = new FolderBrowserDialog { Description = title, UseDescriptionForTitle = true,
                InitialDirectory = root ?? "", ShowNewFolderButton = false };
            if (picker.ShowDialog(this) == DialogResult.OK) LoadProject(picker.SelectedPath);
        }
    }

    static bool LocalPath(string path) => path.Length > 2 && char.IsAsciiLetter(path[0]) && path[1] == ':' && path[2] is '/' or '\\';

    void OpenPending()
    {
        if (!CanLoad || pending == null) return;
        string input = pending;
        pending = null;
        LoadProject(input);
    }

    async void LoadProject(string input, string? baseRef = null, bool working = true, string? source = null)
    {
        if (!CanLoad) return;
        reading = workerBusy = true;
        try
        {
            Emit("loading");
            if (!LocalPath(input)) throw new IOException(Local("Choose a local drive.", "请选择本地磁盘上的项目。"));
            var types = new HashSet<string>(extensions, StringComparer.OrdinalIgnoreCase);
            var snapshot = await Task.Run(() => Repository.Snapshot(input, baseRef, working, types, source));
            if (IsDisposed) return;
            var files = (List<Dictionary<string, object>>)snapshot["files"];
            var nextRoot = (string)snapshot["root"];
            var nextPaths = files.Select(f => (string)f["path"]).ToHashSet();
            snapshot.Remove("files");
            Emit("snapshotStart", snapshot);

            // Keep at most one batch in flight. The page acknowledges delivery
            // after adding each batch to its snapshot, before the next is sent.
            int start = 0;
            while (start < files.Count)
            {
                int end = start, size = 0;
                while (end < files.Count && end - start < 400 && size < 3 * 1024 * 1024)
                    size += files[end++].Values.OfType<string>().Sum(s => s.Length);
                var batch = files.GetRange(start, end - start);
                int token = ++sequence;
                var json = await Task.Run(() => JsonSerializer.Serialize(new { @event = "snapshotChunk", payload = batch, sequence = token }));
                if (IsDisposed) return;
                delivered = new(TaskCreationOptions.RunContinuationsAsynchronously);
                view.CoreWebView2.PostWebMessageAsJson(json);
                await delivered.Task.WaitAsync(TimeSpan.FromSeconds(60));
                if (IsDisposed) return;
                foreach (var item in batch) item.Clear();
                start = end;
            }
            Emit("snapshotEnd");
            root = nextRoot;
            if (root != trustedRoot) trustedRoot = null;
            gitEnabled = snapshot["includeWorking"] is true;
            paths = nextPaths;
            recent = recent.Prepend(root).Distinct(StringComparer.OrdinalIgnoreCase).Take(6).ToArray();
            SavePreferences();
            Emit("recent", recent);
        }
        catch (Exception ex)
        {
            workerBusy = false;
            if (!IsDisposed) Emit("error", ex.Message);
        }
        finally
        {
            delivered = null;
            reading = false;
            if (!IsDisposed) OpenPending();
        }
    }

    async void Codex(JsonElement request)
    {
        if (!request.TryGetProperty("id", out var key) || !key.TryGetInt32(out var id)) return;
        bool project = Field(request, "op") is "overview" or "explain" or "clear";
        if (codexBusy || Updates.Installing || request.GetRawText().Length > 512 * 1024 ||
            (project && (reading || root == null || !request.TryGetProperty("params", out var args) || Field(args, "root") != root)))
        {
            Emit("codex", new { id, error = "busy" });
            return;
        }
        codexBusy = true;
        try { await RunHelper(request, id, Path.GetTempPath(), "codex"); }
        catch (Exception) { Emit("codex", new { id, error = "unavailable" }); }
        finally { codexBusy = false; }
    }

    async Task RunHelper(JsonElement request, int id, string directory, string channel)
    {
        var info = new ProcessStartInfo(Path.Combine(AppContext.BaseDirectory,"Web","Native","BranchTraceGit.exe")) {
            WorkingDirectory = directory, UseShellExecute = false, CreateNoWindow = true,
            RedirectStandardInput = true, RedirectStandardOutput = true,
            StandardInputEncoding = new UTF8Encoding(false), StandardOutputEncoding = Encoding.UTF8
        };
        if (channel == "codex") info.ArgumentList.Add("--codex");
        using var process = Process.Start(info) ?? throw new InvalidOperationException();
        var output = process.StandardOutput.ReadToEndAsync();
        await process.StandardInput.WriteAsync(request.GetRawText());
        process.StandardInput.Close();
        await process.WaitForExitAsync();
        using var json = JsonDocument.Parse(await output);
        if (json.RootElement.TryGetProperty("data", out var data)) Emit(channel, new { id, data });
        else Emit(channel, new { id, error = Field(json.RootElement,"error") });
    }

    async void Workbench(JsonElement request)
    {
        if (!request.TryGetProperty("id", out var key) || !key.TryGetInt32(out var id)) return;
        if (root == null || Field(request,"root") != root || !gitEnabled || Updates.Installing || gitBusy || reading)
        {
            Emit("workbench", new { id, error = "Refresh the current working tree." });
            return;
        }
        gitBusy = true;
        try
        {
            if (Field(request,"op") == "enable")
            {
                var enabled = MessageBox.Show(this, root + "\n\n" + Local("Only enable operations for trusted repositories. Git may run configured filters, helpers and hooks.", "仅对可信仓库启用。Git 可能执行已配置的过滤器、凭据助手和钩子。"),
                    Local("Enable Git operations?", "启用 Git 操作？"), MessageBoxButtons.OKCancel, MessageBoxIcon.Warning) == DialogResult.OK;
                if (enabled) trustedRoot = root;
                Emit("workbench", new { id, data = new { enabled } });
                return;
            }
            if (trustedRoot != root) throw new InvalidOperationException();
            await RunHelper(request, id, root, "workbench");
        }
        catch (Exception) { Emit("workbench", new { id, error = "Git workbench failed. Refresh before retrying." }); }
        finally { gitBusy = false; if (!IsDisposed) OpenPending(); }
    }

    void Reveal(string directory, string path)
    {
        var file = Repository.WorkingFile(directory, path, false);
        Process.Start(new ProcessStartInfo(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), "explorer.exe"))
            { Arguments = $"/select,\"{file}\"", UseShellExecute = false });
    }

    void SetFullScreen(bool enter)
    {
        if (enter == (FormBorderStyle == FormBorderStyle.None)) return;
        if (enter)
        {
            previousState = WindowState;
            previousBounds = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
            var display = Screen.FromControl(this);
            WindowState = FormWindowState.Normal;
            FormBorderStyle = FormBorderStyle.None;
            Bounds = display.Bounds;
        }
        else
        {
            FormBorderStyle = FormBorderStyle.Sizable;
            Bounds = previousBounds;
            WindowState = previousState;
        }
    }
}
