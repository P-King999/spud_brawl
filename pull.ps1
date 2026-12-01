#Requires -Version 7.0
<#
.SYNOPSIS
    一键拉取：把 GitHub 上的最新改动拉到本机。
.EXAMPLE
    .\pull.ps1
#>
[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$Remote       = 'origin'
$Branch       = 'main'
$FallbackRoot = 'D:\code\game01'

function Step($text) { Write-Host "`n==> $text" -ForegroundColor Cyan }
function Ok($text) { Write-Host "    $text" -ForegroundColor Green }
function Note($text) { Write-Host "    $text" -ForegroundColor DarkGray }
function Die($text) {
    Write-Host "`n[x] $text" -ForegroundColor Red
    exit 1
}

# 需要联网的 git 操作：先按全局代理配置跑，代理挂了就自动直连重试
function GitNet {
    param([string[]]$GitArgs)
    $out = @(& git @GitArgs 2>&1 | ForEach-Object { "$_" })
    if ($LASTEXITCODE -eq 0) { return @{ Ok = $true; Out = $out } }
    if (($out -join "`n") -match 'TLS|proxy|unable to access|Could not resolve|Failed to connect|Connection was reset') {
        Note '走代理失败，改直连重试…'
        $out = @(& git -c http.proxy= -c https.proxy= @GitArgs 2>&1 | ForEach-Object { "$_" })
        return @{ Ok = ($LASTEXITCODE -eq 0); Out = $out }
    }
    return @{ Ok = $false; Out = $out }
}

$root = if ($PSScriptRoot -and (Test-Path -LiteralPath (Join-Path $PSScriptRoot '.git'))) { $PSScriptRoot } else { $FallbackRoot }
if (-not (Test-Path -LiteralPath (Join-Path $root '.git'))) { Die "这里不是 git 仓库：$root" }
if (-not (Get-Command git -ErrorAction SilentlyContinue)) { Die '没找到 git，请先安装 Git for Windows' }
Set-Location -LiteralPath $root
Note "仓库：$root"

# 1) 本地改动先落盘，避免拉取时被覆盖或阻塞
$changes = @(git status --porcelain)
if ($changes.Count -gt 0) {
    Step "本机有 $($changes.Count) 处未提交改动，先自动提交"
    git add -A
    git commit -m "拉取前自动提交：$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')" | Out-Null
    if ($LASTEXITCODE -ne 0) { Die 'git commit 失败' }
    Ok '已提交（这些改动不会丢）'
}
$before = (git rev-parse HEAD).Trim()

# 2) 拉取
Step "拉取 $Remote/$Branch"
$fetch = GitNet @('fetch', '--prune', $Remote)
if (-not $fetch.Ok) {
    $fetch.Out | Select-Object -Last 4 | ForEach-Object { Note $_ }
    Die '拉取远端失败，代理和直连都不通'
}

git rev-parse --verify --quiet "refs/remotes/$Remote/$Branch" | Out-Null
if ($LASTEXITCODE -ne 0) { Die "远端还没有 $Branch 分支，先跑一次上传（push.ps1）" }

$base = git merge-base HEAD "refs/remotes/$Remote/$Branch" 2>$null
if (-not $base) {
    Note '本地与远端历史无关，按合并方式拉取'
    $pull = GitNet @('pull', '--allow-unrelated-histories', '--no-rebase', $Remote, $Branch)
}
else {
    $pull = GitNet @('pull', '--rebase', $Remote, $Branch)
}
$pull.Out | ForEach-Object { Note $_ }
if (-not $pull.Ok) { Die '拉取失败或有冲突，git status 看具体文件后再处理' }

# 3) 结果
$after = (git rev-parse HEAD).Trim()
Write-Host ''
if ($before -eq $after) {
    Ok '已经是最新的，本机没有任何变化'
}
else {
    Write-Host "[v] 拉取完成，新增内容：" -ForegroundColor Green
    git --no-pager diff --stat $before $after | ForEach-Object { Note $_ }
}

Write-Host ''
Note '最近提交：'
git --no-pager log --oneline -8 | ForEach-Object { Note $_ }
