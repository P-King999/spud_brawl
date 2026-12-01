#Requires -Version 7.0
<#
.SYNOPSIS
    一键上传：提交本机改动并推送到 GitHub。
.EXAMPLE
    .\push.ps1
    .\push.ps1 "加了第 4 关"
#>
[CmdletBinding()]
param(
    [Parameter(Position = 0)]
    [string]$Message
)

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

# 定位仓库：脚本在仓库根目录就用脚本目录，否则用固定路径（方便复制到 PATH）
$root = if ($PSScriptRoot -and (Test-Path -LiteralPath (Join-Path $PSScriptRoot '.git'))) { $PSScriptRoot } else { $FallbackRoot }
if (-not (Test-Path -LiteralPath (Join-Path $root '.git'))) { Die "这里不是 git 仓库：$root" }
if (-not (Get-Command git -ErrorAction SilentlyContinue)) { Die '没找到 git，请先安装 Git for Windows' }
Set-Location -LiteralPath $root
Note "仓库：$root"

# 1) 本地改动先提交
$changes = @(git status --porcelain)
if ($changes.Count -gt 0) {
    Step "提交本地改动（$($changes.Count) 处）"
    git add -A
    if ($LASTEXITCODE -ne 0) { Die 'git add 失败' }
    if (-not $Message) { $Message = "一键上传：$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')" }
    git commit -m $Message | Out-Null
    if ($LASTEXITCODE -ne 0) { Die 'git commit 失败' }
    Ok "已提交：$Message"
}
else {
    Ok '工作区干净，没有新改动'
}

# 2) 先和远端对齐，避免直推被拒
Step "同步远端 $Remote/$Branch"
$fetch = GitNet @('fetch', '--prune', $Remote)
if (-not $fetch.Ok) {
    $fetch.Out | Select-Object -Last 4 | ForEach-Object { Note $_ }
    Die "拉取远端失败，代理和直连都不通（当前 http.proxy=$((git config --get http.proxy))）"
}

git rev-parse --verify --quiet "refs/remotes/$Remote/$Branch" | Out-Null
$hasRemote = ($LASTEXITCODE -eq 0)
if ($hasRemote) {
    $base = git merge-base HEAD "refs/remotes/$Remote/$Branch" 2>$null
    if (-not $base) {
        Note '本地与远端历史无关（远端已有独立提交），以本机文件为准合并'
        git merge --allow-unrelated-histories -X ours --no-edit "refs/remotes/$Remote/$Branch" | Out-Null
        if ($LASTEXITCODE -ne 0) { Die '自动合并失败，请手动处理冲突（git status 查看）后重跑本脚本' }
    }
    else {
        $behind = [int](git rev-list --count "HEAD..refs/remotes/$Remote/$Branch")
        if ($behind -gt 0) {
            Note "远端领先 $behind 个提交，先变基"
            git rebase "refs/remotes/$Remote/$Branch" | Out-Null
            if ($LASTEXITCODE -ne 0) {
                git rebase --abort 2>$null | Out-Null
                Die '变基失败（可能有冲突），请手动处理；或先跑拉取脚本 pull.ps1'
            }
        }
    }
}
else {
    Note '远端还没有这个分支，这次是首次上传'
}

# 3) 推送
Step "推送到 $Remote/$Branch"
$push = GitNet @('push', '--set-upstream', $Remote, "HEAD:$Branch")
$out = $push.Out
$out | ForEach-Object { Note $_ }
if (-not $push.Ok) {
    $text = ($out | Out-String)
    if ($text -match 'Authentication failed|could not read Username|terminal prompts disabled|Permission denied|wincredman') {
        Write-Host ''
        Die @"
推送失败：GitHub 认证没通过。先手动授权一次，之后就不会再问：
    cd $root
    git push -u origin $Branch
浏览器/弹窗里登录 GitHub 账号即可（凭据会存进 Windows 凭据管理器）。
"@
    }
    Die '推送失败，看上面的 git 输出'
}

$count = [int](git rev-list --count "refs/remotes/$Remote/$Branch" 2>$null)
Write-Host "`n[v] 上传完成：$Remote/$Branch 现有 $count 个提交" -ForegroundColor Green
Note "最新：$(git log -1 --pretty='%h %s')"
