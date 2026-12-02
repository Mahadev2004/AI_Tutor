import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, resolve } from 'node:path'
import { crc32, inflateRawSync } from 'node:zlib'
import { collectPackageFiles, createTestPackage, makeZip, REQUIRED_FILES } from '../scripts/package-test.mjs'

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')
function write(root, path, value) {
  const target = resolve(root, path)
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, value)
}
function fixture(t) {
  const base = mkdtempSync(resolve(tmpdir(), 'cly-package-'))
  const root = resolve(base, 'source')
  t.after(() => rmSync(base, { recursive: true, force: true }))
  for (const path of REQUIRED_FILES) write(root, path, `Fixture: ${path}\n`)
  const pkg = {
    name: 'cly-tutor-voice', version: '1.4.1', engines: { node: '>=24.0.0 <27' },
    scripts: { build: `node -e "require('node:fs').writeFileSync('dist/index.html', 'fresh build')"` },
  }
  write(root, 'package.json', JSON.stringify(pkg))
  write(root, 'package-lock.json', JSON.stringify({ name: pkg.name, version: pkg.version, packages: { '': { version: pkg.version } } }))
  write(root, '.env.example', 'GEMINI_API_KEY=\nCLY_SITE_SECRET=\nCLY_VOICE=Charon\n')
  return { base, root, pkg }
}

// Independently read the central directory and each referenced local record.
// A ZIP that merely concatenates data correctly but has wrong directory offsets fails here.
function readZip(bytes) {
  const end = bytes.length - 22
  assert.equal(bytes.readUInt32LE(end), 0x06054b50)
  const count = bytes.readUInt16LE(end + 10)
  const centralSize = bytes.readUInt32LE(end + 12)
  let offset = bytes.readUInt32LE(end + 16)
  assert.equal(offset + centralSize, end)
  const files = new Map()
  for (let index = 0; index < count; index++) {
    assert.equal(bytes.readUInt32LE(offset), 0x02014b50)
    assert.equal(bytes.readUInt16LE(offset + 4), 0x0314)
    assert.equal(bytes.readUInt16LE(offset + 8), 0x0800)
    assert.equal(bytes.readUInt16LE(offset + 10), 8)
    assert.equal(bytes.readUInt16LE(offset + 12), 0)
    assert.equal(bytes.readUInt16LE(offset + 14), 33)
    const checksum = bytes.readUInt32LE(offset + 16)
    const compressedSize = bytes.readUInt32LE(offset + 20)
    const size = bytes.readUInt32LE(offset + 24)
    const nameSize = bytes.readUInt16LE(offset + 28)
    const extraSize = bytes.readUInt16LE(offset + 30)
    const commentSize = bytes.readUInt16LE(offset + 32)
    const mode = bytes.readUInt32LE(offset + 38) >>> 16
    const localOffset = bytes.readUInt32LE(offset + 42)
    const name = bytes.subarray(offset + 46, offset + 46 + nameSize).toString('utf8')
    assert.equal(bytes.readUInt32LE(localOffset), 0x04034b50)
    assert.equal(bytes.readUInt32LE(localOffset + 14), checksum)
    assert.equal(bytes.readUInt32LE(localOffset + 18), compressedSize)
    assert.equal(bytes.readUInt32LE(localOffset + 22), size)
    const localNameSize = bytes.readUInt16LE(localOffset + 26)
    const localExtraSize = bytes.readUInt16LE(localOffset + 28)
    assert.equal(bytes.subarray(localOffset + 30, localOffset + 30 + localNameSize).toString('utf8'), name)
    const start = localOffset + 30 + localNameSize + localExtraSize
    const content = inflateRawSync(bytes.subarray(start, start + compressedSize))
    assert.equal(content.length, size)
    assert.equal(crc32(content), checksum)
    assert.equal(files.has(name), false)
    files.set(name, { content, mode })
    offset += 46 + nameSize + extraSize + commentSize
  }
  assert.equal(offset, end)
  return files
}

test('release allowlist includes runnable source and curriculum while excluding local secrets and records', t => {
  const { root } = fixture(t)
  for (const path of [
    '.env', '.env.backup', '.npmrc', '.git/config', 'node_modules/ws/package.json',
    'runtime/cly.sqlite', 'data/learner-export.json', 'data/papers/private-progress.json',
    'docs/credentials.json', 'docs/server.log', 'docs/archive.zip', 'docs/private.pem',
    'src/.env.example', 'src/.cache/old.js', 'dist/runtime/cly.sqlite',
    'tests/test-results/trace.json', 'personal-notes.md',
  ]) write(root, path, 'must not be packaged')
  for (const path of [
    'src/App.tsx', 'src/lib/math-transcript.mjs', 'src/lib/math-transcript.d.mts', 'scripts/local-test-profile.mjs', 'tests/example.test.mjs',
    'docs/WEBSITE_DISPLAY.md', 'public/fonts/font.woff2', 'dist/assets/app.js',
  ]) write(root, path, 'reviewed release content')
  const files = collectPackageFiles(root)
  const names = files.map(file => file.path)
  for (const path of REQUIRED_FILES) assert.ok(names.includes(path), path)
  assert.ok(names.includes('scripts/local-test-profile.mjs'))
  assert.ok(names.includes('src/lib/math-transcript.mjs'))
  assert.ok(names.includes('src/lib/math-transcript.d.mts'))
  assert.ok(names.includes('dist/assets/app.js'))
  assert.deepEqual(names, [...names].sort())
  assert.ok(files.every(file => file.bytes.toString() !== 'must not be packaged'))
})

test('repeated packaging is byte-identical and every manifest hash matches the extractable ZIP', t => {
  const { base, root } = fixture(t)
  write(root, 'src/example.ts', 'export const label = "Cly"\n')
  const options = { root, skipBuild: true, sourceCommit: 'a'.repeat(40), sourceTree: 'b'.repeat(40) }
  const first = createTestPackage({ ...options, outputDir: resolve(base, 'first') })
  utimesSync(resolve(root, 'src/example.ts'), new Date('2022-05-01T12:00:00Z'), new Date('2022-05-01T12:00:00Z'))
  const second = createTestPackage({ ...options, outputDir: resolve(base, 'second') })
  const archive = readFileSync(first.zipPath)
  assert.deepEqual(archive, readFileSync(second.zipPath))
  assert.equal(first.sha256, sha256(archive))
  assert.equal(readFileSync(`${first.zipPath}.sha256`, 'utf8'), `${first.sha256}  cly-charon-test-1.4.1.zip\n`)
  const extracted = readZip(archive)
  const prefix = 'cly-charon-test-1.4.1/'
  const manifest = JSON.parse(extracted.get(`${prefix}PACKAGE_MANIFEST.json`).content)
  assert.equal(manifest.version, '1.4.1')
  assert.deepEqual(manifest.source, { commit: 'a'.repeat(40), tree: 'b'.repeat(40), verification: 'caller-supplied references' })
  assert.deepEqual(manifest.build, { command: 'npm run build', executed: false, validationOnly: true })
  assert.equal(extracted.size, manifest.files.length + 1)
  for (const file of manifest.files) {
    const actual = extracted.get(`${prefix}${file.path}`)
    assert.ok(actual, file.path)
    assert.equal(actual.content.length, file.bytes)
    assert.equal(sha256(actual.content), file.sha256)
    assert.equal(actual.mode & 0o777, Number.parseInt(file.mode, 8))
    assert.equal(actual.mode & 0o170000, 0o100000)
  }
  assert.equal(extracted.get(`${prefix}start-charon-test.sh`).mode & 0o777, 0o755)
})

test('normal release packaging rebuilds dist before taking its snapshot', t => {
  const { base, root } = fixture(t)
  write(root, 'dist/index.html', 'stale build')
  const result = createTestPackage({ root, outputDir: resolve(base, 'release') })
  assert.equal(readFileSync(resolve(root, 'dist/index.html'), 'utf8'), 'fresh build')
  assert.equal(result.manifest.build.executed, true)
  assert.equal(result.manifest.build.validationOnly, false)
  assert.equal(readZip(readFileSync(result.zipPath)).get('cly-charon-test-1.4.1/dist/index.html').content.toString(), 'fresh build')
})

test('packager rejects missing distribution files and nonempty example credentials', t => {
  const { root } = fixture(t)
  rmSync(resolve(root, 'dist/test-cly.html'))
  assert.throws(() => collectPackageFiles(root), /Required package file is missing: dist\/test-cly.html/)
  write(root, 'dist/test-cly.html', 'test page')
  write(root, '.env.example', 'GEMINI_API_KEY=unit-test-placeholder\n')
  assert.throws(() => collectPackageFiles(root), /Leave GEMINI_API_KEY empty/)
})

test('packager refuses included symlinks even when they point inside the source folder', t => {
  const { root } = fixture(t)
  try { symlinkSync(resolve(root, 'src/main.tsx'), resolve(root, 'src/linked.ts')) }
  catch (error) {
    if (error.code === 'EPERM' || error.code === 'EACCES') { t.skip('This platform requires privileges to create test symlinks.'); return }
    throw error
  }
  assert.throws(() => collectPackageFiles(root), /Refusing to package a symbolic link: src\/linked.ts/)
})

test('packager validates release version, output destination and source references', t => {
  const { base, root, pkg } = fixture(t)
  assert.throws(() => createTestPackage({ root, skipBuild: true, outputDir: resolve(root, 'releases') }), /outside the source folder/)
  assert.throws(() => createTestPackage({ root, skipBuild: true, sourceCommit: 'short-id' }), /complete 40-character/)
  write(root, 'package.json', JSON.stringify({ ...pkg, version: '1.4.2' }))
  assert.throws(() => createTestPackage({ root, skipBuild: true, outputDir: resolve(base, 'out') }), /versions must match/)
  assert.throws(() => makeZip([{ path: '../outside', bytes: Buffer.from('bad'), mode: 0o644 }], 'cly-test'), /Invalid or duplicate archive path/)
})
