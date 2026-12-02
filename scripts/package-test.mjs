#!/usr/bin/env node
// Node-only release packager. It never loads .env or calls a model provider.
import { constants, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { dirname, extname, isAbsolute, relative, resolve, sep } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseEnv } from 'node:util'
import { crc32, deflateRawSync } from 'node:zlib'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const SOURCE_DIRS = new Set(['src', 'server', 'public', 'integration', 'scripts', 'tests', 'docs', 'dist'])
const ROOT_FILES = new Set([
  '.env.example', '.gitignore', 'package.json', 'package-lock.json', 'index.html',
  'tsconfig.json', 'vite.config.ts', 'postcss.config.cjs', 'tailwind.config.cjs',
  'playwright.config.mjs', 'test-cly.mjs', 'LICENSE', 'LICENCE', 'NOTICE',
  'README.md', 'START_HERE.md', 'CHARON_TESTING.md', 'UPGRADE_NOTES.md',
  'THIRD_PARTY_NOTICES.md', 'TEST_REPORT.md', 'design-qa.md',
])
const CURRICULUM_FILES = [
  'data/tutor15_questions.json',
  'data/papers/cat2025-slot1-full.json',
  'data/papers/CAT_2025_Slot_I_Full_Paper.pdf',
]
const SOURCE_EXTENSIONS = new Set([
  '.mjs', '.js', '.cjs', '.ts', '.mts', '.cts', '.tsx', '.jsx', '.css', '.html', '.json', '.md', '.txt',
  '.bat', '.sh', '.yaml', '.yml', '.svg', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.ico',
  '.woff', '.woff2', '.ttf', '.otf', '.pdf',
])
const OMIT_DIRECTORIES = new Set([
  'node_modules', 'runtime', '.git', '.cache', '.vite', 'coverage', 'test-results',
  'playwright-report', 'releases', 'release', 'tmp', 'temp', '__pycache__',
])
const OMIT_FILE = /(?:\.(?:log|db|sqlite|sqlite3)(?:-(?:wal|shm|journal))?|\.(?:tsbuildinfo|zip|tar|tgz|gz|7z|bak|tmp|pem|key|p12|pfx)|~)$/i
const SECRET_FILE = /^(?:secrets?|credentials?|tokens?|api[-_]?keys?)(?:[._-]|$)/i
const MANIFEST_NAME = 'PACKAGE_MANIFEST.json'
const DOS_DATE = 33 // 1980-01-01; do not copy machine-dependent file timestamps.

export const REQUIRED_FILES = Object.freeze([
  'package.json', 'package-lock.json', '.env.example', 'README.md', 'START_HERE.md',
  'CHARON_TESTING.md', 'server/index.mjs', 'server/config.mjs', 'src/main.tsx',
  'server/conduct.mjs', 'server/teaching-style.mjs', 'docs/VOICE_AND_BEHAVIOUR.md',
  'server/learner-memory.mjs', 'server/personalization.mjs', 'src/components/ai-companion/ClyLearningPreferences.tsx', 'docs/PERSONALISATION.md',
  'src/lib/math-transcript.mjs', 'src/lib/math-transcript.d.mts',
  'scripts/setup.mjs', 'scripts/check-voice.mjs', 'docs/VOICE_DIAGNOSTICS.md', 'start-cly.bat', 'start-cly.sh', 'start-mock.bat',
  'start-charon-test.bat', 'start-charon-test.sh', 'setup.bat', 'setup.sh', 'test-cly.mjs',
  'integration/README.md', 'public/test-cly.html', 'public/audio/pcm16-worklet.js',
  'dist/index.html', 'dist/test-cly.html', 'dist/audio/pcm16-worklet.js',
  ...CURRICULUM_FILES,
])

function comparePath(a, b) { return a.path < b.path ? -1 : a.path > b.path ? 1 : 0 }
function sha256(bytes) { return createHash('sha256').update(bytes).digest('hex') }
function isInside(parent, child) {
  const path = relative(parent, child)
  return path === '' || (!isAbsolute(path) && path !== '..' && !path.startsWith(`..${sep}`))
}
function safeName(name, rootEntry = false) {
  return (!name.startsWith('.') || (rootEntry && ['.env.example', '.gitignore'].includes(name))) &&
    !OMIT_DIRECTORIES.has(name) && !OMIT_FILE.test(name) && !SECRET_FILE.test(name)
}
function rootFileAllowed(name) {
  return ROOT_FILES.has(name) || /^(?:start-[a-zA-Z0-9_-]+|setup)\.(?:bat|sh)$/.test(name)
}
function regularFile(root, path) {
  const absolute = resolve(root, path)
  const stat = lstatSync(absolute)
  if (stat.isSymbolicLink()) throw new Error(`Refusing to package a symbolic link: ${path}`)
  if (!stat.isFile()) throw new Error(`Expected a regular package file: ${path}`)
  // The traversal checks each parent too; this also guards explicitly included data files.
  if (!isInside(realpathSync(root), realpathSync(absolute))) throw new Error(`Package file leaves the source folder: ${path}`)
  const bytes = readFileSync(absolute, { flag: constants.O_RDONLY | (constants.O_NOFOLLOW || 0) })
  return { path, bytes, mode: path.endsWith('.sh') ? 0o755 : 0o644 }
}

/** Explicit source roots, file types and curriculum paths; works without a .git checkout. */
export function collectPackageFiles(root = ROOT) {
  root = realpathSync(root)
  const files = []
  function visit(directory, path = '') {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (!safeName(entry.name, !path)) continue
      const child = path ? `${path}/${entry.name}` : entry.name
      const absolute = resolve(root, child)
      if (!path && !SOURCE_DIRS.has(entry.name) && !rootFileAllowed(entry.name)) continue
      if (entry.isSymbolicLink()) throw new Error(`Refusing to package a symbolic link: ${child}`)
      if (entry.isDirectory()) {
        // Only the declared source directories are traversed at the top level.
        if (path || SOURCE_DIRS.has(entry.name)) visit(absolute, child)
      } else if (entry.isFile()) {
        if ((!path && rootFileAllowed(entry.name)) || (path && SOURCE_EXTENSIONS.has(extname(entry.name).toLowerCase()))) {
          files.push(regularFile(root, child))
        }
      } else {
        throw new Error(`Refusing to package a special file: ${child}`)
      }
    }
  }
  visit(root)
  // data/ is intentionally limited to reviewed curriculum, never local learner exports.
  for (const path of ['data', 'data/papers']) {
    const stat = lstatSync(resolve(root, path))
    if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error(`Expected a real curriculum directory: ${path}`)
  }
  for (const path of CURRICULUM_FILES) files.push(regularFile(root, path))
  files.sort(comparePath)
  const paths = new Set(files.map(file => file.path))
  for (const path of REQUIRED_FILES) if (!paths.has(path)) throw new Error(`Required package file is missing: ${path}`)
  const example = parseEnv(files.find(file => file.path === '.env.example').bytes.toString('utf8'))
  for (const [key, value] of Object.entries(example)) {
    if (/(?:KEY|TOKEN|SECRET|PASSWORD|CREDENTIALS?)$/i.test(key) && value.trim()) {
      throw new Error(`Leave ${key} empty in .env.example before packaging.`)
    }
  }
  return files
}

function uint32(value, label) {
  if (!Number.isSafeInteger(value) || value < 0 || value > 0xffffffff) throw new Error(`${label} exceeds the supported ZIP size.`)
}

/** Classic ZIP with UTF-8 names, fixed times, fixed Unix modes and no extra fields. */
export function makeZip(files, archiveRoot) {
  if (!/^[a-zA-Z0-9._-]+$/.test(archiveRoot)) throw new Error('Invalid archive root name.')
  if (files.length > 65535) throw new Error('Too many files for this ZIP format.')
  const localChunks = [], centralChunks = []
  let offset = 0
  const names = new Set()
  for (const file of [...files].sort(comparePath)) {
    if (!file.path || file.path.startsWith('/') || file.path.includes('\\') || file.path.split('/').some(part => !part || ['.', '..'].includes(part)) || names.has(file.path)) {
      throw new Error(`Invalid or duplicate archive path: ${file.path}`)
    }
    names.add(file.path)
    const name = Buffer.from(`${archiveRoot}/${file.path}`, 'utf8')
    if (name.length > 65535) throw new Error('Archive path is too long.')
    const compressed = deflateRawSync(file.bytes, { level: 9 })
    uint32(file.bytes.length, 'File'); uint32(compressed.length, 'Compressed file'); uint32(offset, 'Archive offset')
    const checksum = crc32(file.bytes)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(8, 8)
    local.writeUInt16LE(DOS_DATE, 12); local.writeUInt32LE(checksum, 14)
    local.writeUInt32LE(compressed.length, 18); local.writeUInt32LE(file.bytes.length, 22); local.writeUInt16LE(name.length, 26)
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(0x0314, 4); central.writeUInt16LE(20, 6)
    central.writeUInt16LE(0x0800, 8); central.writeUInt16LE(8, 10); central.writeUInt16LE(DOS_DATE, 14)
    central.writeUInt32LE(checksum, 16); central.writeUInt32LE(compressed.length, 20); central.writeUInt32LE(file.bytes.length, 24)
    central.writeUInt16LE(name.length, 28)
    central.writeUInt32LE(((0o100000 | file.mode) << 16) >>> 0, 38); central.writeUInt32LE(offset, 42)
    localChunks.push(local, name, compressed); centralChunks.push(central, name)
    offset += local.length + name.length + compressed.length
  }
  const centralSize = centralChunks.reduce((total, chunk) => total + chunk.length, 0)
  uint32(offset, 'Archive offset'); uint32(centralSize, 'Central directory'); uint32(offset + centralSize + 22, 'Archive')
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(centralSize, 12); end.writeUInt32LE(offset, 16)
  return Buffer.concat([...localChunks, ...centralChunks, end])
}

function sourceId(value, label) {
  if (value === undefined) return null
  if (!/^[0-9a-f]{40}$/i.test(value)) throw new Error(`${label} must be a complete 40-character Git object ID.`)
  return value.toLowerCase()
}
function packageInfo(root) {
  const pkg = JSON.parse(regularFile(root, 'package.json').bytes.toString('utf8'))
  const lock = JSON.parse(regularFile(root, 'package-lock.json').bytes.toString('utf8'))
  if (!/^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/.test(pkg.version)) throw new Error('package.json needs a release version.')
  if (lock.version !== pkg.version || lock.packages?.['']?.version !== pkg.version) throw new Error('package.json and package-lock.json versions must match.')
  return pkg
}
function atomicWrite(path, bytes) {
  try {
    const stat = lstatSync(path)
    if (stat.isSymbolicLink() || !stat.isFile()) throw new Error('Release destination must be a regular file.')
  } catch (error) { if (error.code !== 'ENOENT') throw error }
  const temp = `${path}.tmp-${process.pid}`
  try {
    writeFileSync(temp, bytes, { flag: 'wx', mode: 0o644 })
    renameSync(temp, path)
  } finally { rmSync(temp, { force: true }) }
}

export function createTestPackage({ root = ROOT, outputDir, sourceCommit, sourceTree, skipBuild = false } = {}) {
  root = realpathSync(root)
  const pkg = packageInfo(root)
  const source = { commit: sourceId(sourceCommit, '--source-commit'), tree: sourceId(sourceTree, '--source-tree'), verification: 'caller-supplied references' }
  outputDir = resolve(outputDir || resolve(root, '..', 'releases'))
  if (isInside(root, outputDir)) throw new Error('Choose an output directory outside the source folder.')
  mkdirSync(outputDir, { recursive: true })
  outputDir = realpathSync(outputDir)
  if (isInside(root, outputDir)) throw new Error('Choose an output directory outside the source folder.')
  if (!skipBuild) {
    const build = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'build'], {
      cwd: root, stdio: 'inherit', shell: process.platform === 'win32',
    })
    if (build.error || build.status !== 0) throw new Error('Build failed. Install dependencies with npm ci and resolve build errors before packaging.')
  }
  const files = collectPackageFiles(root)
  const archiveRoot = `cly-charon-test-${pkg.version}`
  const manifest = {
    formatVersion: 1,
    name: pkg.name,
    version: pkg.version,
    archiveRoot,
    source,
    build: { command: 'npm run build', executed: !skipBuild, validationOnly: skipBuild },
    node: pkg.engines?.node || '>=24 <27',
    manifestScope: 'All packaged files except PACKAGE_MANIFEST.json itself. The archive SHA-256 is in the external .zip.sha256 file.',
    files: files.map(file => ({ path: file.path, bytes: file.bytes.length, sha256: sha256(file.bytes), mode: file.mode === 0o755 ? '0755' : '0644' })),
  }
  const manifestBytes = Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`)
  const archive = makeZip([...files, { path: MANIFEST_NAME, bytes: manifestBytes, mode: 0o644 }], archiveRoot)
  const zipPath = resolve(outputDir, `${archiveRoot}.zip`)
  const digest = sha256(archive)
  atomicWrite(zipPath, archive)
  atomicWrite(`${zipPath}.sha256`, `${digest}  ${archiveRoot}.zip\n`)
  return { zipPath, sha256: digest, bytes: archive.length, files: files.length + 1, manifest }
}

function usage() {
  return `Build a Cly testing ZIP with source, prebuilt UI and a SHA-256 file manifest.\n\n` +
    `Usage: node scripts/package-test.mjs [options]\n\n` +
    `  --output-dir PATH    Output outside this source folder (default: ../releases).\n` +
    `  --source-commit SHA  Record the published 40-character source commit.\n` +
    `  --source-tree SHA    Record the published 40-character source tree.\n` +
    `  --skip-build         Packaging validation only; marks build as unverified.\n` +
    `  --help               Show this help without building.\n\n` +
    `The normal command runs npm run build first; install dependencies with npm ci.\n` +
    `Source IDs are recorded as supplied, not verified against GitHub. Existing .env,\n` +
    `runtime records, dependencies and Git history are never included.\n`
}
function main(args) {
  const options = {}
  const names = new Map([['--output-dir', 'outputDir'], ['--source-commit', 'sourceCommit'], ['--source-tree', 'sourceTree']])
  const seen = new Set()
  for (let index = 0; index < args.length; index++) {
    const flag = args[index]
    if (flag === '--help') { console.log(usage()); return }
    if (seen.has(flag)) throw new Error(`Repeated option: ${flag}`)
    seen.add(flag)
    if (flag === '--skip-build') options.skipBuild = true
    else if (names.has(flag)) {
      const value = args[++index]
      if (!value || value.startsWith('--')) throw new Error(`Missing value for ${flag}`)
      options[names.get(flag)] = value
    } else throw new Error(`Unknown option: ${flag}. Use --help.`)
  }
  const major = Number(process.versions.node.split('.')[0])
  if (major < 24 || major >= 27) throw new Error('Use Node.js 24, 25 or 26; Node.js 24 is recommended.')
  if (options.skipBuild) console.warn('VALIDATION ONLY: the existing dist/ will be packaged without proving it matches the source. Omit --skip-build for a release.')
  const result = createTestPackage(options)
  console.log(`Created ${result.zipPath}\n${result.files} files; ${result.bytes} bytes\nSHA-256: ${result.sha256}`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try { main(process.argv.slice(2)) }
  catch (error) { console.error(`Packaging failed: ${error.message}`); process.exitCode = 1 }
}
