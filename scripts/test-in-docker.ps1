<#
.SYNOPSIS
  在 Docker 容器内运行 manage-skills 的测试/构建，隔离宿主机环境（禁止宿主机直接跑测试）。
.DESCRIPTION
  - 测试镜像由 Dockerfile.test 构建（node:20-alpine + git + rust），本地已存在时直接复用；
    修改 Dockerfile.test 后需加 -RebuildImage 重建
  - 项目目录只读挂载业务源码之外的依赖：node_modules 使用命名卷 manage-skills-node-modules，
    不会覆盖宿主机的 node_modules，也不会污染宿主机的 Windows 原生二进制
  - 仅当 package-lock.json 的 SHA256 与卷内 node_modules/.lockhash 不一致时才重新执行 npm ci
  - 自动检查 Docker Desktop 是否运行
  - 若项目路径含中文导致挂载失败，请将项目移到纯英文路径后重试
.EXAMPLE
  .\scripts\test-in-docker.ps1
  .\scripts\test-in-docker.ps1 -Task build
  .\scripts\test-in-docker.ps1 -Task all
  .\scripts\test-in-docker.ps1 -Task all -RebuildImage
#>
param(
    [ValidateSet('test', 'build', 'lint', 'typecheck', 'rust', 'all')]
    [string]$Task = 'test',
    [switch]$RebuildImage
)

$ErrorActionPreference = 'Stop'
$projectRoot = (Resolve-Path (Split-Path -Parent $PSScriptRoot)).Path
$imageName = 'manage-skills-test:node20'
$volumeName = 'manage-skills-node-modules'
$dockerfile = Join-Path $projectRoot 'Dockerfile.test'
$lockFile = Join-Path $projectRoot 'package-lock.json'

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    throw '未找到 docker 命令，请先安装 Docker Desktop。'
}
docker info *> $null
if ($LASTEXITCODE -ne 0) {
    throw 'Docker Desktop 未运行，请先启动后重试。'
}

# 1. 构建/复用测试镜像（构建上下文为空，见 .dockerignore）
$imageExists = $false
if (-not $RebuildImage) {
    # docker images 在镜像不存在时返回空输出而非报错，避免 Stop 模式下的 NativeCommandError
    $imageExists = [bool](docker images -q $imageName)
}
if (-not $imageExists) {
    Write-Host "构建测试镜像 $imageName ..." -ForegroundColor Cyan
    docker build -q -f $dockerfile -t $imageName $projectRoot | Out-Null
    if ($LASTEXITCODE -ne 0) { throw '测试镜像构建失败。' }
}

# 2. 计算 lock 文件哈希，用于容器内判断是否需要重新安装依赖
$lockHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $lockFile).Hash.ToLowerInvariant()

# 注意：PowerShell 变量不区分大小写，此处不能命名为 $task（会与参数 $Task 冲突）
if ($Task -eq 'all') {
    $containerTask = 'npm run build && npm test && npm run test:rust'
} elseif ($Task -eq 'rust') {
    $containerTask = 'npm run test:rust'
} else {
    $containerTask = "npm run $Task"
}

# 容器内脚本：哈希一致则跳过 npm ci，否则重装并写入哈希。
# 注意：Windows PowerShell 5.1 向原生命令传参时会错误转义双引号，因此脚本中刻意不使用双引号；
# 哈希通过环境变量 LOCK_HASH 传入，任务通过占位符 __TASK__ 注入。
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
__TASK__
'@
$shellCmd = $shellTemplate.Replace("`r", '').Replace('__TASK__', $containerTask)

Write-Host "容器内执行: $containerTask" -ForegroundColor Cyan
docker run --rm `
    -v "${projectRoot}:/app" `
    -v "${volumeName}:/app/node_modules" `
    -w /app `
    -e CI=1 `
    -e "LOCK_HASH=$lockHash" `
    $imageName `
    sh -c $shellCmd
exit $LASTEXITCODE
