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
    const string Repo = "yangyanlei-jiang/BranchTrace";
    const string Archive = "BranchTrace-Windows-x64.zip";
    static readonly JsonSerializerOptions Json = new() { PropertyNamingPolicy = JsonNamingPolicy.SnakeCaseLower };
    sealed record Asset(string Name, string BrowserDownloadUrl, string Digest, long Size, string State);
    sealed record Release(string TagName, bool Draft, bool Prerelease, Asset[] Assets, string? Body, string? PublishedAt);
    static (Version Version, Asset Asset)? available;
    static bool checking;
    static CancellationTokenSource? download;
    internal static bool Installing { get; private set; }

    static HttpClient Client()
    {
        var client = new HttpClient(new HttpClientHandler { AllowAutoRedirect = false, UseCookies = false });
        client.DefaultRequestHeaders.UserAgent.ParseAdd("BranchTrace");
        client.Timeout = TimeSpan.FromMinutes(10);
        return client;
    }

    internal static async void Check(Action<object> report)
    {
        if (checking || Installing) return;
        checking = true;
        available = null;
        try
        {
            using var client = Client();
            using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(25));
            var metadata = await client.GetStringAsync($"https://api.github.com/repos/{Repo}/releases/latest", timeout.Token);
            var release = JsonSerializer.Deserialize<Release>(metadata, Json) ?? throw new InvalidDataException();
            if (release.Draft || release.Prerelease || !Version.TryParse(release.TagName[1..], out var next) ||
                next.Build < 0 || next.Revision >= 0 || release.TagName != $"v{next}") throw new InvalidDataException();
            var asset = release.Assets.Single(a => a.Name == Archive && a.State == "uploaded");
            if (asset.BrowserDownloadUrl != $"https://github.com/{Repo}/releases/download/v{next}/{Archive}" ||
                asset.Size <= 0 || asset.Digest?.Length != 71 || !asset.Digest.StartsWith("sha256:") ||
                !asset.Digest[7..].All(Uri.IsHexDigit)) throw new InvalidDataException();
            var newer = next > Assembly.GetExecutingAssembly().GetName().Version!;
            if (newer) available = (next, asset);
            string notes = release.Body ?? "";
            report(new { phase = newer ? "available" : "current", version = next.ToString(), size = asset.Size,
                         notes = notes[..Math.Min(16000, notes.Length)], date = release.PublishedAt?[..10] });
        }
        catch (Exception) { report(new { phase = "failed", reason = "check" }); }
        finally { checking = false; }
    }

    internal static void Cancel() => download?.Cancel();

    internal static async void Install(Form owner, string? version, Action<object> report, Action finished)
    {
        if (Installing) return;
        if (available is not { } update || update.Version.ToString() != version)
        {
            report(new { phase = "failed", reason = "check" });
            return;
        }
        Installing = true;
        using var cancel = new CancellationTokenSource();
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancel.Token);
        timeout.CancelAfter(TimeSpan.FromMinutes(10));
        download = cancel;
        string root = AppContext.BaseDirectory;
        string stage = Path.Join(root, ".branchtrace-" + Guid.NewGuid().ToString("N"));
        string reason = "location";
        try
        {
            Directory.CreateDirectory(stage);
            using var client = Client();
            reason = "network";
            await Download(client, update.Asset, stage, timeout.Token, report);
            reason = "verify";
            await Task.Run(() => Extract(stage, update.Version), timeout.Token);
            timeout.Token.ThrowIfCancellationRequested();
            if (owner.IsDisposed) return;
            download = null;
            reason = "install";
            report(new { phase = "installing" });
            SwapAndRestart(root, stage);
            Application.Exit();
        }
        catch (Exception ex)
        {
            if (cancel.IsCancellationRequested) report(new { phase = "cancelled" });
            else report(new { phase = "failed", reason = ex switch {
                InvalidDataException => "verify", UnauthorizedAccessException => "location", _ => reason
            } });
        }
        finally
        {
            if (!Directory.Exists(Path.Join(stage, "backup"))) {
                try { Directory.Delete(stage, true); } catch (Exception e) when (e is IOException or UnauthorizedAccessException) { }
            }
            download = null;
            Installing = false;
            if (!owner.IsDisposed) finished();
        }
    }

    static async Task Download(HttpClient client, Asset asset, string stage, CancellationToken token, Action<object> report)
    {
        using var initial = await client.GetAsync(asset.BrowserDownloadUrl, HttpCompletionOption.ResponseHeadersRead, token);
        var location = initial.Headers.Location;
        if (location is not null && (!location.IsAbsoluteUri || location.Scheme != "https" || !location.IsDefaultPort ||
            location.Host != "release-assets.githubusercontent.com" || !string.IsNullOrEmpty(location.UserInfo))) throw new InvalidDataException();
        using var response = location == null ? initial :
            await client.GetAsync(location, HttpCompletionOption.ResponseHeadersRead, token);
        response.EnsureSuccessStatusCode();
        await using var input = await response.Content.ReadAsStreamAsync(token);
        await using var output = File.Open(Path.Join(stage, Archive), FileMode.CreateNew);
        var buffer = new byte[81920];
        int length, last = -1;
        while ((length = await input.ReadAsync(buffer, token)) > 0) {
            if (output.Length + length > asset.Size) throw new InvalidDataException();
            await output.WriteAsync(buffer.AsMemory(0,length), token);
            int percent = (int)(100.0 * output.Length / asset.Size);
            if (percent > last) {
                last = percent;
                report(new { phase = "downloading", received = output.Length });
            }
        }
        report(new { phase = "verifying", received = output.Length });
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
