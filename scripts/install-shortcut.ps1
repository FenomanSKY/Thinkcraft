# [Diubah oleh Codex - 2026-11-29] Membuat ulang satu shortcut Desktop ke paket Windows atau Electron sumber tanpa konsol.
[CmdletBinding(SupportsShouldProcess)]
param()

$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
$desktop = [Environment]::GetFolderPath('Desktop')
if (-not $desktop -or -not (Test-Path -LiteralPath $desktop -PathType Container)) {
    throw 'Folder Windows Desktop tidak ditemukan.'
}

$shortcutPath = Join-Path $desktop 'Thinkcraft.lnk'
$electron = Join-Path $repoRoot 'node_modules\electron\dist\electron.exe'
$app = Join-Path $repoRoot 'apps\desktop'
$packaged = Join-Path (Split-Path $PSScriptRoot) 'Thinkcraft\Thinkcraft.exe'
$icon = Join-Path $PSScriptRoot 'thinkcraft.ico'

if ($PSCmdlet.ShouldProcess($shortcutPath, 'Membuat ulang shortcut Thinkcraft')) {
    if (Test-Path -LiteralPath $packaged -PathType Leaf) {
        $target = $packaged
        $arguments = ''
        $workingDirectory = Split-Path -Parent $packaged
    } elseif (Test-Path -LiteralPath $electron -PathType Leaf) {
        $target = $electron
        $arguments = '"' + $app + '"'
        $workingDirectory = $repoRoot
    } else {
        throw 'Runtime Electron belum tersedia. Siapkan Thinkcraft dengan start.cmd terlebih dahulu.'
    }

    $shell = New-Object -ComObject WScript.Shell
    $shortcut = $shell.CreateShortcut($shortcutPath)
    $shortcut.TargetPath = $target
    $shortcut.Arguments = $arguments
    $shortcut.WorkingDirectory = $workingDirectory
    $shortcut.IconLocation = "$icon,0"
    $shortcut.Description = 'Thinkcraft'
    $shortcut.Save()
}
