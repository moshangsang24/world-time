import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'

const { DEPLOY_HOST, DEPLOY_PORT, DEPLOY_USER, GITHUB_SHA, CHECKSUM, ROLLBACK } = process.env
const keyDir = process.argv[2]
const origin = `https://${DEPLOY_HOST}`
const islandOrigin = 'https://island.efunrose.com'
const sha256 = data => createHash('sha256').update(data).digest('hex')

async function download(site, path) {
  const response = await fetch(`${site}/${path}`, {
    signal: AbortSignal.timeout(12_000), redirect: 'error', cache: 'no-store',
  })
  if (!response.ok) throw new Error(`${response.url}: HTTP ${response.status}`)
  return Buffer.from(await response.arrayBuffer())
}

function render(site) {
  return execFileSync('google-chrome', [
    '--headless', '--disable-dev-shm-usage', '--window-size=1440,900',
    '--use-angle=swiftshader', '--virtual-time-budget=3000', '--dump-dom', `${site}/`,
  ], { encoding: 'utf8', timeout: 25_000, maxBuffer: 8 * 1024 * 1024,
    env: { PATH: process.env.PATH, HOME: process.env.HOME, LANG: 'C.UTF-8' } })
}

async function verifySite(site, page, commit, files) {
  const version = JSON.parse(await download(site, 'version.json'))
  if (version.commit !== commit) throw new Error(`Wrong public version on ${site}`)
  const entries = Object.entries(files).filter(([name]) => !name.endsWith('.html') || name === page)
  for (let i = 0; i < entries.length; i += 6) {
    await Promise.all(entries.slice(i, i + 6).map(async ([name, hash]) => {
      const bytes = await download(site, name === page ? '' : name)
      if (sha256(bytes) !== hash) throw new Error(`File mismatch on ${site}: ${name}`)
    }))
  }
  console.log(`Verified ${commit}, ${entries.length} files on ${site}`)
}

async function verify({ commit, files }) {
  if (!commit.startsWith(ROLLBACK || GITHUB_SHA)) throw new Error('Unexpected target')
  await verifySite(origin, 'index.html', commit, files)
  const dom = render(origin)
  if (!dom.includes('aria-label="时间"') || !dom.includes('<canvas')) {
    throw new Error('The time controls or visualization did not render')
  }
  // Releases from before the island launch can still be rolled back to.
  if (ROLLBACK && !files['island/index.html']) return
  if (!files['island/index.html'] || !dom.includes(`href="${islandOrigin}/"`)) {
    throw new Error('Missing island entry or navigation link')
  }
  const legacy = await fetch(`${origin}/island/?check=1`, {
    signal: AbortSignal.timeout(12_000), redirect: 'manual',
  })
  if (legacy.status !== 301 || legacy.headers.get('location') !== `${islandOrigin}/?check=1`) {
    throw new Error('Incorrect island redirect')
  }
  await verifySite(islandOrigin, 'island/index.html', commit, files)
  const island = render(islandOrigin)
  if (!island.includes('<canvas') || !island.includes('aria-label="工具"') ||
      !island.includes(`href="${origin}/"`) || island.includes('role="alert"')) {
    throw new Error('Island rendering or navigation failed')
  }
  console.log('Verified both rendered pages, navigation links and island redirect')
}

let command, archive
if (ROLLBACK) {
  if (CHECKSUM || !/^[a-f0-9]{7,40}$/.test(ROLLBACK)) throw new Error('Invalid rollback SHA')
  command = `rollback ${ROLLBACK}`
} else {
  archive = readFileSync('site.zip')
  if (sha256(archive) !== CHECKSUM) throw new Error('Artifact checksum failed')
  command = `deploy ${GITHUB_SHA} ${archive.length} ${CHECKSUM}`
}

// Keep the SSH transaction open. EOF or a timeout restores the previous release.
const ssh = spawn('ssh', [
  '-T', '-F', '/dev/null', '-o', 'BatchMode=yes', '-o', 'IdentitiesOnly=yes',
  '-o', 'StrictHostKeyChecking=yes', '-o', `UserKnownHostsFile=${keyDir}/hosts`,
  '-o', 'ConnectTimeout=15', '-o', 'ServerAliveInterval=10', '-o', 'ServerAliveCountMax=3',
  '-i', `${keyDir}/key`, '-p', DEPLOY_PORT, `${DEPLOY_USER}@${DEPLOY_HOST}`, command,
], { stdio: ['pipe', 'pipe', 'inherit'] })
const closed = once(ssh, 'close')
ssh.stdin.on('error', error => {
  console.error('SSH upload interrupted:', error.message)
  process.exitCode = 1
})
const lines = createInterface({ input: ssh.stdout })[Symbol.asyncIterator]()
if (archive) ssh.stdin.write(archive)
try {
  const ready = await lines.next()
  if (ready.done) throw new Error('Server did not stage the release')
  const release = JSON.parse(ready.value)
  try {
    await verify(release)
  } catch (error) {
    console.warn(error.message, 'Retrying once')
    await delay(2000)
    await verify(release)
  }
  ssh.stdin.end('confirm\n')
  for await (const line of lines) console.log(line)
} finally {
  if (!ssh.stdin.writableEnded) ssh.stdin.end()
  const [code] = await closed
  if (code !== 0) process.exitCode = 1
}
