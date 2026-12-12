import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { lstat, readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'))
const repo = 'https://github.com/lijiaqi-AI-Product-Manager/dsh-agent-compare'
assert.equal(pkg.repository.url.replace(/^git\+/, '').replace(/\.git$/, ''), repo, 'npm must map to the canonical repository')
assert.equal(pkg.name, 'dsh-agent-compare')
assert.equal(pkg.license, 'MIT')
const { version: hostVersion } = await import(pathToFileURL(path.join(root, pkg.main)))
assert.equal(hostVersion, pkg.version, 'Runtime and package versions must match')
assert.ok(pkg.description.includes('DSH') && pkg.description.includes('DeepSeek Harness'))
assert.ok(['dsh', 'dsh-plugin', 'deepseek-harness'].every(keyword => pkg.keywords.includes(keyword)))
assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml')
assert.equal(pkg.dsh.client.platform, 'web')
assert.ok(pkg.engines.dsh)
for (const name of Object.keys({ ...pkg.dependencies, ...pkg.optionalDependencies })) {
  assert.ok(!name.startsWith('@deepseek-ai/'), 'Host packages must stay in peerDependencies')
}
for (const name of Object.keys(pkg.peerDependencies)) {
  if (name.startsWith('@deepseek-ai/')) assert.equal(pkg.peerDependenciesMeta[name]?.optional, true)
}

async function localFile(relative) {
  assert.equal(typeof relative, 'string')
  assert.ok(relative.length && !relative.includes('\\') && !relative.split('/').includes('..') && !path.isAbsolute(relative), 'Asset paths must stay inside this repository')
  const file = path.resolve(root, relative)
  assert.ok(file.startsWith(root + path.sep))
  assert.ok((await lstat(file)).isFile(), `${relative} must be a regular file`)
  return readFile(file)
}

for (const entry of [pkg.main, pkg.types, pkg.exports['./client'], pkg.exports['./core'].default, pkg.exports['./core'].types, pkg.dsh.bundle.patch]) await localFile(entry.replace(/^\.\//, ''))
const patch = (await localFile('cordis.patch.yml')).toString('utf8')
assert.match(patch, /id: agent-compare\s/)
assert.match(patch, /name: ['"]?dsh-agent-compare['"]?\s/)
// A source dependency must run without requiring a build allowance.
assert.equal(pkg.scripts.prepare, undefined)
assert.equal(pkg.scripts.install, undefined)
assert.equal(pkg.scripts.postinstall, undefined)

function pngSize(bytes) {
  assert.ok(bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])), 'Expected a PNG image')
  assert.equal(bytes.toString('ascii', 12, 16), 'IHDR')
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }
}
const icon = pngSize(await localFile('assets/icon.png'))
assert.equal(icon.width, icon.height, 'The storefront icon must be square')
assert.ok(icon.width >= 180 && icon.width <= 1024)

const screenshots = JSON.parse(await localFile('screenshots.json'))
assert.ok(Array.isArray(screenshots) && screenshots.length >= 1 && screenshots.length <= 8)
assert.equal(new Set(screenshots).size, screenshots.length)
const evidence = JSON.parse(await localFile('docs/media/screenshots/manifest.json'))
assert.equal(evidence.schema, 'agentcompare.screenshots/v1')
assert.equal(evidence.privatePathsHidden, true)
for (const file of evidence.files) {
  const bytes = await localFile(file.path), size = pngSize(bytes)
  assert.ok(size.width >= 640 && size.height >= 360, 'Use readable product screenshots')
  assert.equal(bytes.length, file.bytes)
  assert.equal(createHash('sha256').update(bytes).digest('hex'), file.sha256)
}
const gallery = JSON.parse(await localFile('assets/readme/gallery-3.5.1/manifest.json'))
assert.equal(gallery.schema, 'agentcompare.gallery/v1')
// A patch release may keep the gallery recorded on an earlier version of the same
// major line; the guides label the recording with the version it was made on.
const versionParts = version => version.split('.').map(Number)
const notNewer = (recorded, current) => { const [a, b] = [versionParts(recorded), versionParts(current)]; for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] < b[i]; return true }
assert.ok(notNewer(gallery.packageVersion, pkg.version) && versionParts(gallery.packageVersion)[0] === versionParts(pkg.version)[0], 'The gallery must come from this or an earlier release of the same major version')
for (const guide of ['README.md', 'README.en.md']) assert.ok((await localFile(guide)).toString('utf8').includes(gallery.packageVersion), `${guide} must name the version the gallery was recorded on`)
assert.equal(gallery.privatePathsHidden, true)
assert.match(gallery.capturePackageVersion, /^\d+\.\d+\.\d+$/)
assert.match(gallery.runtimeSource, /^[a-f0-9]{40}$/)
assert.match(gallery.runtimeArchiveSha256, /^[a-f0-9]{64}$/)
assert.deepEqual(screenshots, gallery.files.map(file => file.url))
assert.equal(gallery.files.filter(file => file.kind === 'illustration').length, 2)
assert.equal(gallery.files.filter(file => file.kind === 'screenshot').length, 6)
for (const file of gallery.files) {
  assert.ok(file.path.startsWith('assets/readme/gallery-3.5.1/'), 'Gallery media must stay in the repository-only asset directory')
  assert.equal(file.url, repo.replace('https://github.com/', 'https://raw.githubusercontent.com/') + '/main/' + file.path, 'Gallery URLs must use the canonical repository on GitHub hosting')
  assert.ok(!new URL(file.url).search && !new URL(file.url).hash)
  const bytes = await localFile(file.path), size = pngSize(bytes)
  assert.ok(size.width >= 640 && size.height >= 360, 'Use readable gallery images')
  assert.equal(size.width, file.width)
  assert.equal(size.height, file.height)
  assert.equal(bytes.length, file.bytes)
  assert.equal(createHash('sha256').update(bytes).digest('hex'), file.sha256)
  assert.ok(typeof file.title === 'string' && file.title.trim())
}
for (const view of gallery.supplementary ?? []) {
  assert.ok(view.path.startsWith('assets/readme/gallery-3.5.1/'))
  const bytes = await localFile(view.path), size = pngSize(bytes)
  assert.deepEqual(size, { width: view.width, height: view.height })
  assert.equal(bytes.length, view.bytes)
  assert.equal(createHash('sha256').update(bytes).digest('hex'), view.sha256)
}
const motion = gallery.motion
assert.equal(motion.capturePackageVersion, gallery.packageVersion)
assert.match(motion.runtimeSource, /^[a-f0-9]{40}$/)
assert.match(motion.runtimeArchiveSha256, /^[a-f0-9]{64}$/)
assert.equal(motion.hostRestart, true)
assert.equal(motion.privatePathsHidden, true)
assert.equal(motion.gifPlaysOnce, true)
assert.equal(motion.files.length, 2)
assert.deepEqual(motion.files.map(file => file.file).sort(), ['comparison-demo.mp4', 'comparison-preview.gif'])
for (const file of motion.files) {
  assert.equal(file.path, 'assets/readme/gallery-3.5.1/' + file.file)
  const bytes = await localFile(file.path)
  assert.equal(bytes.length, file.bytes)
  assert.equal(createHash('sha256').update(bytes).digest('hex'), file.sha256)
  if (file.file.endsWith('.gif')) {
    assert.match(bytes.toString('ascii', 0, 6), /^GIF8[79]a$/)
    assert.deepEqual([bytes.readUInt16LE(6), bytes.readUInt16LE(8)], [file.width, file.height])
    assert.ok(file.seconds > 0 && file.seconds <= 5)
    assert.ok(!bytes.includes('NETSCAPE2.0'), 'The inline preview must not loop')
  } else {
    assert.equal(bytes.toString('ascii', 4, 8), 'ftyp')
    assert.ok(file.seconds > 20 && file.seconds < 30)
  }
}
assert.ok(pkg.files.includes('assets') && pkg.files.includes('screenshots.json'))
console.log(JSON.stringify({ package: pkg.name, version: pkg.version, bundle: true, prebuiltEntries: true, icon, screenshots: screenshots.length, illustrations: 2, runtimeCaptures: 6, galleryCaptureVersion: gallery.capturePackageVersion, galleryCaptureSource: gallery.runtimeSource, archivedCaptureVersion: evidence.packageVersion }))
