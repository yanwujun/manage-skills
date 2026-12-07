<#
.SYNOPSIS
  在 Docker 容器内用 Playwright 渲染桌面端界面，重生成 docs/images/manual 下的使用手册截图。
.DESCRIPTION
  - 镜像由 Dockerfile.shots 构建（官方 Playwright 镜像 + Noto CJK 字体），本地已存在时复用；
    修改 Dockerfile.shots 或 Playwright 版本后加 -RebuildImage 重建
  - 项目目录挂载到 /app，node_modules 使用独立命名卷，不污染宿主机的 Windows 依赖
  - 仅当 package-lock.json 的 SHA256 与卷内 .lockhash 不一致时才重新 npm ci
  - 界面数据来自演示模式（VITE_DEMO=1），不读取真实用户目录，截图里不会出现本机信息
.EXAMPLE
  .\scripts\shots-in-docker.ps1
  .\scripts\shots-in-docker.ps1 -RebuildImage
#>
param(
    [switch]$RebuildImage
)

$ErrorActionPreference = 'Stop'
$projectRoot = (Resolve-Path (Split-Path -Parent $PSScriptRoot)).Path
$imageName = 'manage-skills-shots:playwright1.49'
$volumeName = 'manage-skills-node-modules-shots'
$dockerfile = Join-Path $projectRoot 'Dockerfile.shots'
$lockFile = Join-Path $projectRoot 'package-lock.json'

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    throw '未找到 docker 命令，请先安装 Docker Desktop。'
}
docker info *> $null
if ($LASTEXITCODE -ne 0) {
    throw 'Docker Desktop 未运行，请先启动后重试。'
}

$imageExists = $false
if (-not $RebuildImage) {
    $imageExists = [bool](docker images -q $imageName)
}
if (-not $imageExists) {
    Write-Host "构建截图镜像 $imageName ..." -ForegroundColor Cyan
    docker build -q -f $dockerfile -t $imageName $projectRoot | Out-Null
    if ($LASTEXITCODE -ne 0) { throw '截图镜像构建失败。' }
}

$lockHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $lockFile).Hash.ToLowerInvariant()

# 说明：Windows PowerShell 5.1 传参时会错误转义双引号，脚本内刻意不用双引号。
$shellTemplate = @'
set -e
current=$(cat node_modules/.lockhash 2>/dev/null || true)
if [ x$current != x$LOCK_HASH ]; then
  echo '[deps] package-lock.json 已变更或首次运行，执行 npm ci ...'
  npm ci --no-audit --no-fund
  echo $LOCK_HASH > node_modules/.lockhash
else
  echo '[deps] 依赖未变化，跳过 npm ci'
fi
npm run shots
'@
$shellCmd = $shellTemplate.Replace("`r", '')

Write-Host '容器内渲染并截图 ...' -ForegroundColor Cyan
docker run --rm `
    --ipc=host `
    -v "${projectRoot}:/app" `
    -v "${volumeName}:/app/node_modules" `
    -w /app `
    -e CI=1 `
    -e "LOCK_HASH=$lockHash" `
    $imageName `
    sh -c $shellCmd
exit $LASTEXITCODE