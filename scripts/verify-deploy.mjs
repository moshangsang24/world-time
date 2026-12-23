import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'

const { DEPLOY_HOST, DEPLOY_PORT, DEPLOY_USER, GITHUB_SHA, CHECKSUM, ROLLBACK } = process.env
const keyDir = process.argv[2]
const origin = `https://${DEPLOY_HOST}`
const sha256 = data => createHash('sha256').update(data).digest('hex')

async function download(path) {
  const response = await fetch(`${origin}/${path}`, {
    signal: AbortSignal.timeout(12_000), redirect: 'error', cache: 'no-store',
  })
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`)
  return Buffer.from(await response.arrayBuffer())
}

async function verify({ commit, files }) {
  if (!commit.startsWith(ROLLBACK || GITHUB_SHA)) throw new Error('Unexpected target')
  const version = JSON.parse(await download('version.json'))
  if (version.commit !== commit) throw new Error('Wrong public version')
  const entries = Object.entries(files)
  for (let i = 0; i < entries.length; i += 6) {
    await Promise.all(entries.slice(i, i + 6).map(async ([name, hash]) => {
      const bytes = await download(name === 'index.html' ? '' : name)
      if (sha256(bytes) !== hash) throw new Error(`File mismatch: ${name}`)
    }))
  }
  const dom = execFileSync('google-chrome', [
    '--headless', '--disable-dev-shm-usage', '--window-size=1440,900',
    '--virtual-time-budget=3000', '--dump-dom', `${origin}/`,
  ], { encoding: 'utf8', timeout: 25_000, maxBuffer: 8 * 1024 * 1024,
    env: { PATH: process.env.PATH, HOME: process.env.HOME, LANG: 'C.UTF-8' } })
  if (!dom.includes('aria-label="时间"') || !dom.includes('<canvas')) {
    throw new Error('The time controls or visualization did not render')
  }
  console.log(`Verified ${commit}, ${entries.length} files and the rendered UI`)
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
