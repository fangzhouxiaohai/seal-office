#!/usr/bin/env node
/**
 * 海豹办公后端部署：Spring Boot 云服务、管理后台和内置转换服务。
 *
 * 用法：
 *   node scripts/deploy-backend.cjs --check            只读体检：服务状态、版本摘要、公网入口、nginx 上游
 *   node scripts/deploy-backend.cjs --dry-run          本地构建并打包，打印将执行的远程脚本，不连接服务器
 *   node scripts/deploy-backend.cjs                    构建 → 上传 → 备份 → 替换 → 重启 → 验收，失败自动回滚
 *   node scripts/deploy-backend.cjs --skip-build       使用现有 target/*.jar 与 seal-admin-web/dist 部署
 *
 * 凭据：环境变量 SEAL_DEPLOY_PASSWORD，或 .upgrade-private/deploy-server.json 的 password（该目录已被 .gitignore 排除）。
 * 密码只通过 SSH_ASKPASS 助手经子进程环境传递，不出现在命令行参数，也不写入文件。
 */
const fs = require('node:fs')
const path = require('node:path')
const { createHash, randomBytes } = require('node:crypto')
const { spawnSync } = require('node:child_process')

const ROOT = path.resolve(__dirname, '..')
const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'))).version
const source = file => fs.readFileSync(path.join(__dirname, file), 'utf8').replace(/\r\n/g, '\n')
const SERVER = {
  host: '103.236.97.150',
  port: 22,
  user: 'root',
  siteRoot: '/www/wwwroot/seal.xingmasoft.com',
  jar: '/www/server/java_project/seal-server/seal-server.jar',
  // Java 进程自 2026-11-23 起由宝塔「Java 项目」登记托管，单元名为 spring_<项目名>
  service: 'spring_seal-cloud',
  localPort: 8097,
  publicBase: 'https://seal.xingmasoft.com',
  nginxExtension: '/www/server/panel/vhost/nginx/extension/seal.xingmasoft.com',
}
const ADMIN_TITLE = '海豹办公云端管理'

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')
const quote = value => "'" + String(value).replace(/'/g, "'\\''") + "'"

function parseArgs(argv) {
  const known = new Set(['--check', '--dry-run', '--skip-build', '--skip-tests'])
  for (const arg of argv) if (!known.has(arg)) throw new Error('未知参数：' + arg)
  return {
    check: argv.includes('--check'),
    dryRun: argv.includes('--dry-run'),
    skipBuild: argv.includes('--skip-build'),
    skipTests: argv.includes('--skip-tests'),
  }
}

function readCredentials() {
  const file = path.join(ROOT, '.upgrade-private/deploy-server.json')
  let stored = {}
  if (fs.existsSync(file)) stored = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''))
  const password = process.env.SEAL_DEPLOY_PASSWORD || stored.password || ''
  if (!password) throw new Error('缺少服务器密码：设置 SEAL_DEPLOY_PASSWORD，或在 .upgrade-private/deploy-server.json 写入 password')
  return { password, host: stored.host || SERVER.host, user: stored.user || SERVER.user, port: Number(stored.port || SERVER.port) }
}

function run(command, args, options = {}) {
  // npm run 注入的项目级 allow-scripts 不能传给另一份锁文件的 npm ci。
  if (command === 'npm') {
    const env = { ...process.env }
    for (const key of Object.keys(env)) if (/^npm_config_allow_scripts$/i.test(key)) delete env[key]
    options = { env, ...options }
  }
  const result = spawnSync(command, args, { encoding: 'utf8', windowsHide: true, shell: process.platform === 'win32' && /^(npm|mvn)$/.test(command), ...options })
  if (result.error || result.status !== 0) {
    throw new Error(`${command} ${args.join(' ')} 失败：${(result.stderr || result.stdout || result.error?.message || '').trim().slice(-2000)}`)
  }
  return result.stdout || ''
}

function tarCreateArgs(archive, stage, forceLocal) {
  return [...(forceLocal ? ['--force-local'] : []), '-cf', archive, '-C', stage, '.']
}

/** 本地构建：后端全量测试后打包，管理后台 npm ci + build。 */
function build({ skipTests }) {
  console.log('== 构建 seal-server' + (skipTests ? '（跳过测试）' : '（含全量测试）'))
  run('mvn', ['-q', '-B', ...(skipTests ? ['-DskipTests'] : []), 'package'], { cwd: path.join(ROOT, 'seal-server'), stdio: ['ignore', 'pipe', 'pipe'] })
  console.log('== 构建 seal-admin-web')
  run('npm', ['ci', '--no-audit', '--no-fund'], { cwd: path.join(ROOT, 'seal-admin-web') })
  run('npm', ['run', 'build'], { cwd: path.join(ROOT, 'seal-admin-web') })
}

/** 找出可执行 jar 与后台产物，并做内容校验。 */
function locateArtifacts() {
  const target = path.join(ROOT, 'seal-server/target')
  const jars = fs.existsSync(target) ? fs.readdirSync(target).filter(name => /^seal-server(-[^/]+)?\.jar$/.test(name) && !name.endsWith('.original')) : []
  if (jars.length !== 1) throw new Error('seal-server/target 下应恰有一个可执行 jar，实际：' + (jars.join('、') || '无'))
  const jar = path.join(target, jars[0])
  const jarBytes = fs.readFileSync(jar)
  if (jarBytes.subarray(0, 2).toString('latin1') !== 'PK' || jarBytes.length < 10 * 1024 * 1024) throw new Error('jar 文件异常：' + jar)
  const dist = path.join(ROOT, 'seal-admin-web/dist')
  const index = path.join(dist, 'index.html')
  if (!fs.existsSync(index)) throw new Error('管理后台未构建：缺少 seal-admin-web/dist/index.html')
  const html = fs.readFileSync(index, 'utf8')
  if (!html.includes(ADMIN_TITLE)) throw new Error('管理后台入口标题不正确')
  const entry = html.match(/src="\/admin\/(assets\/[^"]+\.js)"/)
  if (!entry || !fs.existsSync(path.join(dist, entry[1]))) throw new Error('管理后台入口脚本缺失')
  const pages = fs.readdirSync(path.join(dist, 'assets')).filter(name => /^converter-[\w-]+\.js$/.test(name))
  if (pages.length !== 1) throw new Error('未找到唯一的后台文档转换页面')
  const page = fs.readFileSync(path.join(dist, 'assets', pages[0]))
  if (!page.includes('seal-builtin')) throw new Error('后台未构建内置引擎状态检查')
  return { jar, jarSha: sha256(jarBytes), dist, adminEntry: '/admin/' + entry[1], adminEntrySha: sha256(fs.readFileSync(path.join(dist, entry[1]))),
    converterPage: '/admin/assets/' + pages[0], converterPageSha: sha256(page) }
}

function stageConverter(app) {
  fs.mkdirSync(app)
  for (const name of ['package.json', 'package-lock.json']) {
    fs.copyFileSync(path.join(ROOT, 'converter', name), path.join(app, name))
  }
  run('npm', ['ci', '--omit=dev', '--ignore-scripts', '--no-bin-links', '--prefer-offline', '--no-audit', '--no-fund'], { cwd: app })
  run(process.execPath, [path.join(ROOT, 'converter/compact-xls.cjs')], {cwd:app})
  fs.writeFileSync(path.join(app, 'package.json'), JSON.stringify({ version }))
  for (const file of ['main/office', 'main/documentFormats.json',
    'main/textCodec.js', 'mobile/web/public/fonts/NotoSansSC.ttf', 'mobile/web/public/fonts/OFL.txt',
    'converter/index.cjs', 'converter/managed.cjs', 'converter/engine.cjs', 'converter/formats.cjs', 'converter/pdf.cjs', 'converter/test.cjs', 'converter/worker.cjs',
    'converter/scheduler.cjs','converter/scheduler.test.cjs','converter/stress.cjs','converter/deploy/monitor.py','converter/deploy/seal-converter-monitor.service']) {
    fs.cpSync(path.join(ROOT, file), path.join(app, file), {
      recursive: true, filter: name => !/\.test\.js$|__fixtures__$/.test(name),
    })
  }
  for (const args of [['converter/test.cjs'], ['converter/scheduler.test.cjs'], ['converter/stress.cjs','--memory']]) {
    console.log(run(process.execPath, args, { cwd: app }))
  }
}

function converterControl() {
  return `converter_control() {
  python3 - "$1" ${quote(version)} ${quote(SERVER.siteRoot + '/data/converter-settings.json')} <<'PY'
${source('converter-control.py')}
PY
}`
}

function deployScript({ id, remote, jarSha, adminEntry, adminEntrySha, archiveSha, converterPage, converterPageSha }) {
  const s = SERVER
  return `set -eu
SITE=${quote(s.siteRoot)}; REMOTE=${quote(remote)}; JAR=${quote(s.jar)}; ID=${quote(id)}
exec 9>/run/lock/seal-office-backend.lock
flock -n 9
cd "$REMOTE"
test "$(sha256sum release.tar.gz | cut -d' ' -f1)" = ${quote(archiveSha || '')}
tar --no-overwrite-dir --no-same-owner -xzf release.tar.gz
chmod 700 "$REMOTE"
mkdir -p app/converter/deploy
cat >app/converter/deploy/seal-office-converter.service <<'UNITFILE'
${source('../converter/deploy/seal-office-converter.service')}
UNITFILE
${converterControl()}
${source('deploy-converter.sh')}
test "$(sha256sum seal-server.jar | cut -d' ' -f1)" = ${quote(jarSha)}
test -f admin/index.html
grep -q ${quote(ADMIN_TITLE)} admin/index.html
test -f "$JAR"
test -d "$SITE/admin"
cp -a "$JAR" "$REMOTE/previous-seal-server.jar"
cp -a "$SITE/admin" "$REMOTE/admin.backup-$ID"
prepare_converter
jar_changed=0
admin_changed=0
restore() {
  trap - ERR HUP TERM
  set +e
  echo '!! 验收失败，恢复原版本'
  rollback_converter || echo '转换服务回滚失败，请立即检查' >&2
  if [ "$admin_changed" = 1 ]; then
    if [ -d "$SITE/admin" ]; then mv "$SITE/admin" "$REMOTE/admin.failed"; fi
    cp -a "$REMOTE/admin.backup-$ID" "$SITE/admin"
  fi
  if [ "$jar_changed" = 1 ]; then
    cp -a "$REMOTE/previous-seal-server.jar" "$JAR"
    systemctl restart ${quote(s.service)}
  fi
  exit 1
}
set -E
trap restore ERR
trap restore HUP TERM
switch_converter
if ! cmp -s "$JAR" seal-server.jar; then
cp seal-server.jar "$JAR.next"
chown --reference="$JAR" "$JAR.next"
chmod --reference="$JAR" "$JAR.next"
mv -f "$JAR.next" "$JAR"
jar_changed=1
systemctl restart ${quote(s.service)}
fi
cp -a admin "$SITE/admin.next-$ID"
chmod -R u=rwX,go=rX "$SITE/admin.next-$ID"
chown -R --reference="$SITE/admin" "$SITE/admin.next-$ID"
mv "$SITE/admin" "$SITE/admin.replaced-$ID"
admin_changed=1
mv "$SITE/admin.next-$ID" "$SITE/admin"
ok=0
for i in $(seq 1 60); do
  if curl --fail --silent --max-time 5 http://127.0.0.1:${s.localPort}/v1/capabilities >/dev/null; then ok=1; break; fi
  sleep 2
done
test "$ok" = 1
systemctl is-active --quiet ${quote(s.service)}
curl --fail --silent --max-time 15 ${quote(s.publicBase + '/api/v1/capabilities')} | grep -q '"version"'
curl --fail --silent --max-time 15 ${quote(s.publicBase + '/admin/')} | grep -q ${quote(ADMIN_TITLE)}
test "$(curl --fail --silent --max-time 15 ${quote(s.publicBase + adminEntry)} | sha256sum | cut -d' ' -f1)" = ${quote(adminEntrySha)}
test "$(curl --fail --silent --max-time 15 ${quote(s.publicBase + converterPage)} | sha256sum | cut -d' ' -f1)" = ${quote(converterPageSha || '')}
code=$(curl --silent --output /dev/null --write-out '%{http_code}' --max-time 15 ${quote(s.publicBase + '/api/v1/admin/overview/stats')})
test "$code" = 401
verify_converter
trap - ERR HUP TERM
rm -rf "$SITE/admin.replaced-$ID" "$REMOTE/app" "$REMOTE/admin"
rm -f release.tar.gz seal-server.jar
echo "部署完成：$ID"
`
}

/** 只读体检脚本。 */
function checkScript() {
  const s = SERVER
  return `set -eu
${converterControl()}
converter_control check
echo "服务 ${s.service}: $(systemctl is-active ${quote(s.service)} 2>&1)"
echo "jar 摘要: $(sha256sum ${quote(s.jar)} 2>&1 | cut -d' ' -f1)"
echo "jar 修改时间: $(stat -c %y ${quote(s.jar)} 2>&1)"
echo "本机接口: $(curl -s -o /dev/null -w '%{http_code}' --max-time 10 http://127.0.0.1:${s.localPort}/v1/capabilities)"
echo "公网接口: $(curl -s -o /dev/null -w '%{http_code}' --max-time 15 ${quote(s.publicBase + '/api/v1/capabilities')})"
echo "公网后台: $(curl -s --max-time 15 ${quote(s.publicBase + '/admin/')} | grep -o '<title>[^<]*</title>')"
echo "数据概览统计接口(未登录应 401): $(curl -s -o /dev/null -w '%{http_code}' --max-time 15 ${quote(s.publicBase + '/api/v1/admin/overview/stats')})"
echo "nginx 上游端口: $(grep -ho 'proxy_pass http://127.0.0.1:[0-9]*' ${quote(s.nginxExtension)}/*.conf 2>/dev/null | sort | uniq -c | tr '\\n' ';')"
`
}

function sshSession(credentials, id) {
  const askDir = path.join(ROOT, '.upgrade-private')
  fs.mkdirSync(askDir, { recursive: true, mode: 0o700 })
  const ask = path.join(askDir, `backend-ask-${id}${process.platform === 'win32' ? '.cmd' : '.sh'}`)
  if (process.platform === 'win32') fs.writeFileSync(ask, '@echo off\r\nnode -e "process.stdout.write(process.env.SEAL_DEPLOY_PASSWORD)"\r\n')
  else { fs.writeFileSync(ask, '#!/bin/sh\nprintf %s "$SEAL_DEPLOY_PASSWORD"\n'); fs.chmodSync(ask, 0o700) }
  const env = { ...process.env, SEAL_DEPLOY_PASSWORD: credentials.password, SSH_ASKPASS: ask, SSH_ASKPASS_REQUIRE: 'force', DISPLAY: process.env.DISPLAY || 'localhost:0' }
  const common = ['-o', 'StrictHostKeyChecking=yes', '-o', 'PreferredAuthentications=password', '-o', 'PubkeyAuthentication=no', '-o', 'NumberOfPasswordPrompts=1', '-o', 'ConnectTimeout=20']
  const target = `${credentials.user}@${credentials.host}`
  return {
    ssh: script => run('ssh', ['-T', ...common, '-p', String(credentials.port), target, 'bash -s'], { input: script, env }),
    scp: (local, remote) => run('scp', [...common, '-P', String(credentials.port), local, `${target}:${remote}`], { env }),
    close: () => fs.rmSync(ask, { force: true }),
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2))
  const id = new Date().toISOString().replace(/\D/g, '').slice(0, 14) + '-' + randomBytes(3).toString('hex')
  if (options.check) {
    const session = sshSession(readCredentials(), id)
    try {
      console.log(session.ssh(checkScript()))
    } finally { session.close() }
    return
  }
  if (!options.skipBuild) build(options)
  const artifacts = locateArtifacts()
  const remote = `/www/backup/seal-cloud/backend-${id}`
  console.log(`jar: ${path.basename(artifacts.jar)} sha256=${artifacts.jarSha}`)
  console.log(`后台入口: ${artifacts.adminEntry} sha256=${artifacts.adminEntrySha}`)
  const stage = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'seal-backend-'))
  const archive = stage + '.tar.gz'
  let session
  try {
    run(process.execPath, ['scripts/check-office-free.cjs', '--check'], { cwd: ROOT })
    stageConverter(path.join(stage, 'app'))
    fs.copyFileSync(artifacts.jar, path.join(stage, 'seal-server.jar'))
    fs.cpSync(artifacts.dist, path.join(stage, 'admin'), { recursive: true })
    const gnuTar = process.platform === 'win32' && /GNU tar/i.test(run('tar', ['--version']))
    run('tar', tarCreateArgs(archive, stage, gnuTar).map(arg => arg === '-cf' ? '-czf' : arg))
    const script = deployScript({ id, remote, ...artifacts, archiveSha: sha256(fs.readFileSync(archive)) })
    if (options.dryRun) { console.log('--- 将在服务器执行 ---\n' + script); return }
    session = sshSession(readCredentials(), id)
    session.ssh(`set -eu\nmkdir -m 700 ${quote(remote)}\n`)
    session.scp(archive, `${remote}/release.tar.gz`)
    console.log(session.ssh(script))
    console.log(session.ssh(checkScript()))
  } finally {
    session?.close()
    fs.rmSync(archive, { force: true })
    fs.rmSync(stage, { recursive: true, force: true })
  }
}

if (require.main === module) main().catch(error => { console.error('后端部署中止：' + error.message); process.exitCode = 1 })
module.exports = { stageConverter, parseArgs, deployScript, checkScript, locateArtifacts, tarCreateArgs }
