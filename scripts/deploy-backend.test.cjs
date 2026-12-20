const test = require('node:test')
const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { parseArgs, deployScript, checkScript, tarCreateArgs } = require('./deploy-backend.cjs')

const sample = { id: '20261125120000-abc123', remote: '/www/wwwroot/seal.xingmasoft.com/backend-releases/20261125120000-abc123', jarSha: 'a'.repeat(64), adminEntry: '/admin/assets/index-x.js', adminEntrySha: 'b'.repeat(64) }
const git = process.platform === 'win32' && spawnSync('where.exe', ['git.exe'], { encoding: 'utf8' }).stdout?.split(/\r?\n/)[0]
const gitBash = git && path.resolve(path.dirname(git), '../bin/bash.exe')
const bash = gitBash && fs.existsSync(gitBash) ? gitBash : 'bash'
const bashSyntax = script => spawnSync(bash, ['-n'], { input: script, encoding: 'utf8' })

test('参数只接受已知开关', () => {
  assert.deepEqual(parseArgs(['--check']), { check: true, dryRun: false, skipBuild: false, skipTests: false })
  assert.throws(() => parseArgs(['--force']), /未知参数/)
  assert.throws(() => parseArgs(['--retire-legacy']), /未知参数/)
})

test('部署脚本先备份再替换，失败时恢复 jar 与后台目录', () => {
  const script = deployScript(sample)
  assert.equal(bashSyntax(script).status, 0, bashSyntax(script).stderr)
  assert.ok(script.indexOf('previous-seal-server.jar') < script.indexOf('mv -f "$JAR.next" "$JAR"'))
  assert.ok(script.indexOf('admin.backup-$ID') < script.indexOf('mv "$SITE/admin.next-$ID" "$SITE/admin"'))
  assert.ok(script.indexOf('trap restore ERR') < script.lastIndexOf('systemctl restart'))
  assert.match(script, /127\.0\.0\.1:8097\/v1\/capabilities/)
  assert.match(script, /海豹办公云端管理/)
  assert.match(script, new RegExp(sample.jarSha))
  assert.doesNotMatch(script, /8096/)
})

test('重启由宝塔 Java 项目登记的 spring_seal-cloud 单元，不再引用已移除的 seal-cloud-java', () => {
  const script = deployScript(sample)
  assert.match(script, /systemctl restart 'spring_seal-cloud'/)
  assert.match(script, /systemctl is-active --quiet 'spring_seal-cloud'/)
  assert.doesNotMatch(script, /seal-cloud-java/)
  const check = checkScript()
  assert.match(check, /systemctl is-active 'spring_seal-cloud'/)
  assert.doesNotMatch(check, /seal-cloud-java/)
})

test('体检脚本语法正确，且不再引用已下线的旧 Node/PHP 服务', () => {
  const check = checkScript()
  assert.equal(bashSyntax(check).status, 0, bashSyntax(check).stderr)
  assert.doesNotMatch(check, /seal-cloud\.service/)
  assert.doesNotMatch(check, /seal-admin-php/)
  assert.doesNotMatch(check, /8096/)
})

test('Windows 下 GNU tar 使用 --force-local 避免盘符被当成远端主机', () => {
  assert.deepEqual(tarCreateArgs('E:\\tmp\\a.tar', 'E:\\tmp\\stage', true),
    ['--force-local', '-cf', 'E:\\tmp\\a.tar', '-C', 'E:\\tmp\\stage', '.'])
  assert.deepEqual(tarCreateArgs('E:\\tmp\\a.tar', 'E:\\tmp\\stage', false),
    ['-cf', 'E:\\tmp\\a.tar', '-C', 'E:\\tmp\\stage', '.'])
})

test('转换服务独立验收先于切换，失败恢复原服务，体检核对引擎', () => {
  const script = deployScript(sample)
  assert.match(script, /tar --no-overwrite-dir --no-same-owner -xzf release\.tar\.gz\nchmod 700 "\$REMOTE"/)
  assert.ok(script.includes('prepare_converter'))
  assert.ok(script.indexOf('prepare_converter\n') < script.indexOf('switch_converter\n'))
  assert.ok(script.includes('rollback_converter'))
  assert.ok(script.includes('verify_converter'))
  assert.match(script, /RootDirectory=\/opt\/seal-office-converter\/builtin/)
  assert.doesNotMatch(script, /seal-office-converter-proc|umount/)
  assert.match(checkScript(), /seal-builtin/)
})

test('在隔离目录切换并回滚，原引擎与服务单元均恢复', t => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'seal-worker-test-'))
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }))
  const helper = fs.readFileSync(path.join(__dirname, 'deploy-converter.sh'), 'utf8').replace(/\r\n/g, '\n')
  const input = `set -eu
ID=test
${helper}
BASE="$PWD"
NEXT="$BASE/next"
PREVIOUS="$BASE/previous"
LIVE="$BASE/builtin"
UNIT="$BASE/unit"
MONITOR="$BASE/monitor"
REMOTE="$BASE/backup"
mkdir -p "$NEXT" "$LIVE" "$REMOTE" app/converter/deploy
echo original > "$LIVE/version"
echo original > "$REMOTE/previous-worker.service"
echo updated > "$NEXT/version"
echo updated > app/converter/deploy/seal-office-converter.service
echo sampler > app/converter/deploy/seal-converter-monitor.service
systemctl() { echo "$*" >> actions; }
converter_control() { echo "$1" >> actions; }
switch_converter
grep -qx updated "$LIVE/version"
grep -qx updated "$UNIT"
rollback_converter
grep -qx original "$LIVE/version"
grep -qx original "$UNIT"
test ! -e "$MONITOR"
grep -qx updated "$BASE/failed-test/version"
grep -qx restore actions
`
  const result = spawnSync(bash, [], { input, cwd, encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)
})
