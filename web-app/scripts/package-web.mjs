#!/usr/bin/env node
// 海豹办公网页版打包脚本：构建 web-app 并归档为 release/v<version>/seal-office-<version>-web.zip
// 仅用于部署网页版，不进入管理后台版本更新、官网客户端下载入口和仓库发行页。
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = path.resolve(appRoot, '..');
const rootPkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
const version = rootPkg.version;
if (!version) {
  console.error('无法从根 package.json 读取版本号');
  process.exit(1);
}

function run(cmd, args, cwd) {
  const res = spawnSync(cmd, args, { cwd, stdio: 'inherit' });
  if (res.status !== 0) process.exit(res.status ?? 1);
}

run('npm', ['run', 'build'], appRoot);

const dist = path.join(appRoot, 'dist');
if (!fs.existsSync(path.join(dist, 'index.html'))) {
  console.error('构建产物缺少 dist/index.html');
  process.exit(1);
}

const outDir = path.join(repoRoot, 'release', 'v' + version);
fs.mkdirSync(outDir, { recursive: true });
const zipName = 'seal-office-' + version + '-web.zip';
const zipPath = path.join(outDir, zipName);
if (fs.existsSync(zipPath)) fs.rmSync(zipPath);

const zip = spawnSync('zip', ['-r', '-X', '-q', zipPath, '.', '-x', '*.DS_Store'], { cwd: dist, stdio: 'inherit' });
if (zip.error || zip.status !== 0) {
  console.error('打包失败：需要系统提供 zip 命令（macOS/Linux 自带；Windows 可在 Git Bash 或 WSL 中执行）');
  process.exit(zip.status ?? 1);
}

const sha256 = createHash('sha256').update(fs.readFileSync(zipPath)).digest('hex');
fs.writeFileSync(zipPath + '.sha256', sha256 + '  ' + zipName + '\n');
console.log('已生成：' + zipPath);
console.log('SHA-256：' + sha256);
console.log('提示：部署到静态站点后需配置 History 路由回退到 index.html（例如 try_files $uri $uri/ /index.html）。');
