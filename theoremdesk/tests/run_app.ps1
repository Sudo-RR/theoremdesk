param(
    [Parameter(Mandatory = $true)][string]$AppRoot,
    [ValidateSet('general', 'workflow', 'refinement', 'latex', 'wizard-create', 'restore')][string]$Mode = 'workflow',
    [string]$TestRoot
)
$ErrorActionPreference = 'Stop'
$app = (Get-Item -LiteralPath $AppRoot).FullName
$executable = Join-Path $app 'TheoremDesk.exe'
$extension = Join-Path $app 'resources/app/extensions/theoremdesk.theoremdesk-core'
if (!(Test-Path -LiteralPath $executable) -or !(Test-Path -LiteralPath "$extension/package.json")) { throw 'AppRoot must be a complete Windows TheoremDesk app.' }
$repo = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$temporary = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\') + '\'
if ($TestRoot) {
    $root = [IO.Path]::GetFullPath($TestRoot)
    if (!$root.StartsWith($temporary, [StringComparison]::OrdinalIgnoreCase) -or !(Test-Path -LiteralPath "$root/theoremdesk-test.json")) { throw 'Reuse only a temporary TestRoot created by this launcher.' }
    $marker = Get-Content -LiteralPath "$root/theoremdesk-test.json" -Raw | ConvertFrom-Json
    if ($marker.owner -ne 'TheoremDesk app test') { throw 'Unrecognised test workspace.' }
} else {
    if ($Mode -eq 'restore') { throw 'Restore requires the TestRoot from a completed general test.' }
    $root = Join-Path $temporary ('td-app-test-' + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path "$root/project", "$root/profile/User" -Force | Out-Null
    @{ owner = 'TheoremDesk app test' } | ConvertTo-Json | Set-Content -LiteralPath "$root/theoremdesk-test.json"
    Set-Content -LiteralPath "$root/profile/User/settings.json" -Value '{"latex-workshop.latex.autoBuild.run":"never","workbench.startupEditor":"none"}'
}
if ($Mode -eq 'general' -and !(Test-Path -LiteralPath "$root/project/notes.md")) {
    [IO.File]::WriteAllText("$root/project/notes.md", "# Pendulum notes`nThe pendulum period is T = 4 sqrt(L/g) K(k), where K(k) is the complete elliptic integral of the first kind.`n", [Text.UTF8Encoding]::new($false))
}

# Automation credential configuration can lose empty values on GUI launch.
# These isolated tests only initialise local Git repositories; they never use
# the launcher's Git credentials. Change only the child's environment.
    $results = Join-Path $root "$Mode-results.json"
    $arguments = @(
        '--user-data-dir', "`"$root/profile`"", '--shared-data-dir', "`"$root/shared`"",
        '--extensions-dir', "`"$root/extensions`"", '--disable-workspace-trust', '--skip-welcome', '--skip-release-notes',
        "--extensionDevelopmentPath=`"$extension`"", "--extensionTestsPath=`"$repo/theoremdesk/tests/app/index.js`"", "`"$root/project`""
    )
    $start = [Diagnostics.ProcessStartInfo]::new()
    $start.FileName = $executable
    $start.Arguments = $arguments -join ' '
    $start.WorkingDirectory = $repo
    $start.UseShellExecute = $false
    $start.CreateNoWindow = $true
    $start.WindowStyle = [Diagnostics.ProcessWindowStyle]::Hidden
    foreach ($name in @($start.EnvironmentVariables.Keys)) {
        if ($name -like 'GIT_CONFIG*') { $start.EnvironmentVariables.Remove($name) }
    }
    $start.EnvironmentVariables['TD_APP_TEST_MODE'] = $Mode
    $start.EnvironmentVariables['TD_APP_TEST_OUT'] = $results
    $process = [Diagnostics.Process]::Start($start)
    [pscustomobject]@{ TestRoot = $root; Results = $results; ProcessId = $process.Id } | ConvertTo-Json
