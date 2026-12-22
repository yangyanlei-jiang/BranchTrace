# Run with PowerShell 7 on Windows. .NET publishes its own runtime with the app.
$ErrorActionPreference = "Stop"
Set-Location (Split-Path $PSScriptRoot)
$version = ([xml](Get-Content Windows/BranchTrace.csproj -Raw)).Project.PropertyGroup.Version
$build = [IO.Directory]::CreateDirectory((Join-Path $PWD "build")).FullName
$stage = Join-Path $build ([guid]::NewGuid().ToString("N"))
$app = Join-Path $stage "BranchTrace"
$zip = Join-Path $stage "BranchTrace-Windows-x64.zip"
try {
    dotnet publish Windows/BranchTrace.csproj -c Release -r win-x64 --self-contained -o $app
    if ($LASTEXITCODE -ne 0) { throw "Windows publish failed" }
    # Older installed clients replace Web as a unit during an in-app update.
    # Native is outside the WebView asset allowlist.
    $nativeDir = [IO.Directory]::CreateDirectory((Join-Path $app "Web/Native")).FullName
    go -C Workbench build -trimpath -ldflags="-s -w" -o (Join-Path $nativeDir "BranchTraceGit.exe") .
    if ($LASTEXITCODE -ne 0) { throw "Git workbench build failed" }
    $binary = Join-Path $app "BranchTrace.exe"
    $info = [Diagnostics.FileVersionInfo]::GetVersionInfo($binary)
    if ($info.ProductName -ne "BranchTrace" -or "$($info.FileMajorPart).$($info.FileMinorPart).$($info.FileBuildPart)" -ne $version) {
        throw "Unexpected Windows executable or version"
    }
    [IO.Compression.ZipFile]::CreateFromDirectory($app, $zip, [IO.Compression.CompressionLevel]::Optimal, $true)
    $verify = Join-Path $stage "verify"
    [IO.Compression.ZipFile]::ExtractToDirectory($zip, $verify)
    foreach ($file in @((Get-Item LICENSE)) + @(Get-ChildItem Web -Recurse -File -Include *.html,*.css,*.js)) {
        $relative = [IO.Path]::GetRelativePath($PWD.Path, $file.FullName)
        $copy = Join-Path $verify "BranchTrace" $relative
        if ((Get-FileHash $copy).Hash -ne (Get-FileHash $file.FullName).Hash) { throw "Resource mismatch $relative" }
    }
    if ((Get-FileHash $binary).Hash -ne (Get-FileHash (Join-Path $verify "BranchTrace/BranchTrace.exe")).Hash) {
        throw "Executable mismatch"
    }
    if ((Get-FileHash (Join-Path $nativeDir "BranchTraceGit.exe")).Hash -ne (Get-FileHash (Join-Path $verify "BranchTrace/Web/Native/BranchTraceGit.exe")).Hash) {
        throw "Git workbench mismatch"
    }
    Move-Item -LiteralPath $zip -Destination (Join-Path $build "BranchTrace-Windows-x64.zip") -Force
}
finally {
    if (Test-Path -LiteralPath $stage) { Remove-Item -LiteralPath $stage -Recurse -Force }
}
