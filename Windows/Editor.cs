using System.Diagnostics;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;

namespace BranchTrace;

internal sealed partial class MainWindow
{
    string? editorPath;

    // Ask Windows for just the associated executable. Never evaluate a file
    // association's shell command, argument template or URL protocol.
    [DllImport("shlwapi.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
    static extern int AssocQueryStringW(uint flags, uint query, string association,
        string verb, [Out] StringBuilder output, ref uint length);

    static string? DefaultEditor(string extension)
    {
        const uint executable = 2; // ASSOCSTR_EXECUTABLE
        var result = new StringBuilder(32768);
        uint length = (uint)result.Capacity;
        return AssocQueryStringW(0, executable, extension, "open", result, ref length) == 0 ? result.ToString() : null;
    }

    static string? Protocol(string executable)
    {
        string name = Path.GetFileNameWithoutExtension(executable).ToLowerInvariant();
        if (name.EndsWith("64", StringComparison.Ordinal)) name = name[..^2];
        return name switch
        {
            "code" or "code - insiders" or "cursor" or "codium" or "windsurf" => "goto",
            "phpstorm" or "webstorm" or "idea" or "goland" or "pycharm" or "clion" or
            "rider" or "rubymine" or "rustrover" or "datagrip" or "studio" => "line",
            "sublime_text" or "subl" => "suffix",
            _ => null
        };
    }

    bool TrustedEditor(string? exe, bool userSelected)
    {
        if (exe == null || !LocalPath(exe) || !exe.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) ||
            Protocol(exe) == null || !exe.Equals(Path.GetFullPath(exe), StringComparison.OrdinalIgnoreCase)) return false;
        if (new DriveInfo(exe[..3]).DriveType == DriveType.Network) return false;
        bool Within(string directory) => directory.Length > 0 &&
            exe.StartsWith(Path.TrimEndingDirectorySeparator(directory) + "\\", StringComparison.OrdinalIgnoreCase);
        if (root != null && Within(Path.GetFullPath(root))) return false;
        var local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        if (!userSelected && !Within(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles)) &&
            !Within(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86)) &&
            !Within(Path.Combine(local, "Programs")) && !Within(Path.Combine(local, "JetBrains"))) return false;
        if (!File.Exists(exe)) return false;
        for (string? item = exe; item != null; item = Path.GetDirectoryName(item))
            if (File.GetAttributes(item).HasFlag(FileAttributes.ReparsePoint)) return false;
        return true;
    }

    bool ConfigureEditor()
    {
        using var dialog = new Form {
            Text = Local("Editor for code navigation", "代码跳转编辑器"), ClientSize = new Size(524, 216),
            StartPosition = FormStartPosition.CenterParent, FormBorderStyle = FormBorderStyle.FixedDialog,
            ShowInTaskbar = false, MinimizeBox = false, MaximizeBox = false, AutoScaleMode = AutoScaleMode.Font
        };
        var system = new RadioButton { Left = 18, Top = 14, AutoSize = true, Checked = editorPath == null,
            Text = Local("Use the Windows default editor for each file type", "使用 Windows 为各文件类型设置的默认编辑器") };
        var custom = new RadioButton { Left = 18, Top = 47, AutoSize = true, Checked = editorPath != null,
            Text = Local("Use a specific editor", "使用指定编辑器") };
        var path = new TextBox { Left = 38, Top = 78, Width = 370, ReadOnly = true, Text = editorPath ?? "" };
        var browse = new Button { Left = 417, Top = 76, Size = new Size(88, 29), Text = Local("Browse…", "浏览…") };
        var help = new Label { Left = 38, Top = 112, Size = new Size(465, 48),
            Text = Local("Choose a trusted VS Code, Cursor, JetBrains or Sublime Text executable (.exe).",
                "请选择可信的 VS Code、Cursor、JetBrains 或 Sublime Text 可执行文件（.exe）。") };
        var save = new Button { Left = 317, Top = 170, Size = new Size(90, 30), Text = Local("Save", "保存") };
        var cancel = new Button { Left = 415, Top = 170, Size = new Size(90, 30), Text = Local("Cancel", "取消"), DialogResult = DialogResult.Cancel };
        dialog.Controls.AddRange([system, custom, path, browse, help, save, cancel]);
        dialog.AcceptButton = save;
        dialog.CancelButton = cancel;
        browse.Click += (_, _) =>
        {
            using var picker = new OpenFileDialog { Filter = Local("Editor (*.exe)|*.exe", "编辑器 (*.exe)|*.exe"), RestoreDirectory = true };
            if (picker.ShowDialog(dialog) != DialogResult.OK) return;
            path.Text = picker.FileName;
            custom.Checked = true;
        };
        save.Click += (_, _) =>
        {
            try
            {
                if (custom.Checked && !TrustedEditor(path.Text, true))
                {
                    MessageBox.Show(dialog, Local("Select a supported local editor outside the repository.",
                        "请选择仓库目录之外、受支持的本地编辑器。"), dialog.Text);
                    return;
                }
                editorPath = system.Checked ? null : path.Text;
                SavePreferences();
                dialog.DialogResult = DialogResult.OK;
            }
            catch (Exception ex) { MessageBox.Show(dialog, ex.Message, dialog.Text); }
        };
        return dialog.ShowDialog(this) == DialogResult.OK;
    }

    void OpenEditor(string directory, string relativePath, int line)
    {
        if (directory != root || !paths.Contains(relativePath)) return;
        try
        {
            string ext = Path.GetExtension(relativePath).ToLowerInvariant();
            if (ext.Length < 2 || !(extensions.Contains(ext[1..]) ||
                ext is ".css" or ".scss" or ".less" or ".html" or ".json" or ".xml" or ".md" or ".txt" or
                    ".yaml" or ".yml" or ".toml" or ".sql" or ".cs" or ".rs" or ".kt" or ".swift"))
                throw new IOException(Local("Choose a supported source or text file.", "请选择支持的源码或文本文件。"));
            string? exe = editorPath ?? DefaultEditor(ext);
            if (!TrustedEditor(exe, editorPath != null))
            {
                var change = MessageBox.Show(this, Local("This editor cannot be used for line navigation. Choose a supported editor?",
                    "当前编辑器无法按行跳转，是否选择受支持的编辑器？"), Text, MessageBoxButtons.YesNo, MessageBoxIcon.Information);
                if (change != DialogResult.Yes || !ConfigureEditor()) return;
                exe = editorPath ?? DefaultEditor(ext);
                if (!TrustedEditor(exe, editorPath != null)) return;
            }
            var file = Repository.WorkingFile(directory, relativePath, true);
            var start = new ProcessStartInfo(exe!) { UseShellExecute = false, WorkingDirectory = Path.GetDirectoryName(exe!)! };
            var number = line.ToString(CultureInfo.InvariantCulture);
            switch (Protocol(exe!))
            {
                case "goto": start.ArgumentList.Add("--goto"); goto case "suffix";
                case "suffix": start.ArgumentList.Add(file + ":" + number); break;
                case "line":
                    start.ArgumentList.Add("--line");
                    start.ArgumentList.Add(number);
                    start.ArgumentList.Add(file);
                    break;
                default: return;
            }
            using var process = Process.Start(start);
        }
        catch (Exception ex)
        {
            MessageBox.Show(this, Local("Cannot open this working tree file.", "无法打开此工作区文件。") +
                "\n" + ex.Message, Text, MessageBoxButtons.OK, MessageBoxIcon.Warning);
        }
    }
}
