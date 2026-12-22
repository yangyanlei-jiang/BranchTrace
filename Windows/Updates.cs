using System.Diagnostics;
using System.IO.Compression;
using System.Net;
using System.Net.Http;
using System.Reflection;
using System.Security.Cryptography;
using System.Text.Json;

namespace BranchTrace;

internal static class Updates
{
    internal static string Language = "en";
    static string T(string en, string zh) => Language == "zh" ? zh : en;
    const string Repo = "yangyanlei-jiang/BranchTrace";
    const string Archive = "BranchTrace-Windows-x64.zip";
    static readonly JsonSerializerOptions Json = new() { PropertyNamingPolicy = JsonNamingPolicy.SnakeCaseLower };
    sealed record Asset(string Name, string BrowserDownloadUrl, string Digest, long Size, string State);
    sealed record Release(string TagName, bool Draft, bool Prerelease, Asset[] Assets);
    static bool busy;

    internal static async void Check(Form owner, bool manual)
    {
        if (busy) return;
        busy = true;
        var installing = false;
        string title = owner.Text;
        try
        {
            using var client = new HttpClient(new HttpClientHandler { AllowAutoRedirect = false, UseCookies = false });
            client.DefaultRequestHeaders.UserAgent.ParseAdd("BranchTrace");
            client.Timeout = TimeSpan.FromMinutes(10);
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(25));
            var metadata = await client.GetStringAsync($"https://api.github.com/repos/{Repo}/releases/latest", timeout.Token);
            var release = JsonSerializer.Deserialize<Release>(metadata, Json) ?? throw new InvalidDataException();
            if (release.Draft || release.Prerelease || !Version.TryParse(release.TagName[1..], out var next) ||
                next.Build < 0 || next.Revision >= 0 || release.TagName != $"v{next}") throw new InvalidDataException();
            if (owner.IsDisposed) return;
            var local = Assembly.GetExecutingAssembly().GetName().Version!;
            if (next <= local) {
                if (manual) MessageBox.Show(owner, T("You're up to date.", "已是最新版本。"), "BranchTrace");
                return;
            }
            var asset = release.Assets.Single(a => a.Name == Archive && a.State == "uploaded");
            if (asset.BrowserDownloadUrl != $"https://github.com/{Repo}/releases/download/v{next}/{Archive}" ||
                asset.Size <= 0 || asset.Digest?.Length != 71 || !asset.Digest.StartsWith("sha256:")) throw new InvalidDataException();
            if (MessageBox.Show(owner, T($"Download BranchTrace {next} from GitHub, verify and restart? Current watches will be cleared.",
                $"发现 BranchTrace {next}。从 GitHub 下载并校验后重启？当前追踪列表会清空。"), "BranchTrace",
                MessageBoxButtons.YesNo, MessageBoxIcon.Information, MessageBoxDefaultButton.Button2) != DialogResult.Yes) return;
            installing = true;
            owner.Text = T("BranchTrace — Downloading update…", "BranchTrace — 正在下载更新…");
            using var cancel = new CancellationTokenSource(TimeSpan.FromMinutes(10));
            var root = AppContext.BaseDirectory;
            string stage = Path.Join(root, ".branchtrace-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(stage);
            try
            {
                await Download(client, asset, stage, cancel.Token);
                await Task.Run(() => Extract(stage, next));
                if (owner.IsDisposed) return;
                SwapAndRestart(root, stage);
                Application.Exit();
            }
            finally
            {
                if (!Directory.Exists(Path.Join(stage, "backup"))) {
                    try { Directory.Delete(stage, true); } catch (IOException) { }
                }
            }
        }
        catch (Exception)
        {
            if (!owner.IsDisposed && (manual || installing))
                MessageBox.Show(owner, T("The update could not be completed. Check your connection and folder permissions or use GitHub Releases.",
                    "更新未完成，请检查网络和目录写入权限，或从 GitHub 发布页手动下载。"), "BranchTrace");
        }
        finally { if (!owner.IsDisposed) owner.Text = title; busy = false; }
    }

    static async Task Download(HttpClient client, Asset asset, string stage, CancellationToken token)
    {
        using var initial = await client.GetAsync(asset.BrowserDownloadUrl, HttpCompletionOption.ResponseHeadersRead, token);
        var location = initial.Headers.Location;
        if (location is not null && (!location.IsAbsoluteUri || location.Scheme != "https" || !location.IsDefaultPort ||
            location.Host != "release-assets.githubusercontent.com" || !string.IsNullOrEmpty(location.UserInfo))) throw new InvalidDataException();
        using var response = location == null ? initial :
            await client.GetAsync(location, HttpCompletionOption.ResponseHeadersRead, token);
        if (response.StatusCode != HttpStatusCode.OK) throw new InvalidDataException();
        await using var input = await response.Content.ReadAsStreamAsync(token);
        await using var output = File.Open(Path.Join(stage, Archive), FileMode.CreateNew);
        var buffer = new byte[81920];
        int length;
        while ((length = await input.ReadAsync(buffer, token)) > 0) {
            if (output.Length + length > asset.Size) throw new InvalidDataException();
            await output.WriteAsync(buffer.AsMemory(0,length), token);
        }
        output.Position = 0;
        if (output.Length != asset.Size || !Convert.ToHexString(await SHA256.HashDataAsync(output, token))
            .Equals(asset.Digest[7..], StringComparison.OrdinalIgnoreCase)) throw new InvalidDataException();
    }

    static void Extract(string stage, Version target)
    {
        using var zip = ZipFile.OpenRead(Path.Join(stage, Archive));
        foreach (var entry in zip.Entries) {
            var name = entry.FullName.Replace('\\','/');
            if (!name.StartsWith("BranchTrace/", StringComparison.Ordinal) || name.Contains(':') ||
                name.Split('/').Any(x => x == ".." || x.EndsWith(' ') || x.EndsWith('.'))) throw new InvalidDataException();
        }
        zip.ExtractToDirectory(stage);
        var app = Path.Join(stage,"BranchTrace");
        var info = FileVersionInfo.GetVersionInfo(Path.Join(app,"BranchTrace.exe"));
        if (info.ProductName != "BranchTrace" || new Version(info.FileMajorPart,info.FileMinorPart,info.FileBuildPart) != target ||
            !File.Exists(Path.Join(app,"Web","Native","BranchTraceGit.exe")) ||
            !File.Exists(Path.Join(app,"Web","index.html")) || !File.Exists(Path.Join(app,"LICENSE"))) throw new InvalidDataException();
    }

    // Replace only the files shipped with the portable app. Preserve the backup
    // until the replacement process starts, even on locked or read-only volumes.
    static void SwapAndRestart(string root, string stage)
    {
        var exe = Path.Join(root,"BranchTrace.exe");
        if (!string.Equals(Environment.ProcessPath, exe, StringComparison.OrdinalIgnoreCase)) throw new IOException();
        var backup = Directory.CreateDirectory(Path.Join(stage,"backup")).FullName;
        var undo = new Stack<Action>();
        try
        {
            foreach (string name in new[] { "Web", "LICENSE", "BranchTrace.exe" }) {
                string current = Path.Join(root,name), newer = Path.Join(stage,"BranchTrace",name), old = Path.Join(backup,name);
                if ((File.GetAttributes(current) & FileAttributes.ReparsePoint) != 0) throw new IOException();
                Action<string,string> move = name == "Web" ? Directory.Move : File.Move;
                move(current,old);
                undo.Push(() => move(old,current));
                move(newer,current);
                undo.Push(() => move(current,newer));
            }
            if (Process.Start(new ProcessStartInfo(exe) { WorkingDirectory = root, UseShellExecute = false }) is null) throw new IOException();
        }
        catch
        {
            while (undo.Count > 0) undo.Pop()();
            throw;
        }
        // The previous executable can stay locked until this process exits.
        try { File.Delete(Path.Join(stage,Archive)); } catch (IOException) { }
    }
}
