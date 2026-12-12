import assert from 'node:assert/strict'
import test from 'node:test'
import { assertReleaseProfile, releaseProfilePath } from '../scripts/pack-harmony.mjs'

test('上架包和独立 HAP 必须签入当前主体的发布 Profile', () => {
  const 当前 = Buffer.from([1, 2, 3])
  assert.doesNotThrow(() => assertReleaseProfile(当前, Buffer.from(当前)))
  assert.throws(() => assertReleaseProfile(当前, Buffer.from([1, 2, 4])), /当前主体/)
  assert.throws(() => assertReleaseProfile(Buffer.alloc(0), Buffer.alloc(0)), /当前主体/)
})

test('Windows 默认使用已确认的签名目录，不读旧主体备份', () => {
  assert.match(releaseProfilePath({}, 'win32'), /^D:[\\/]seal-office-signing[\\/]harmony[\\/]seal-office-release-20261023Release\.p7b$/)
  assert.match(releaseProfilePath({ SEAL_SIGNING_ROOT: 'E:/signing' }, 'win32'), /^E:[\\/]signing[\\/]harmony[\\/]seal-office-release-20261023Release\.p7b$/)
})
