import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'

const { DEPLOY_HOST, DEPLOY_PORT, DEPLOY_USER, GITHUB_SHA, CHECKSUM, ROLLBACK } = process.env
const keyDir = process.argv[2]
const sites = JSON.parse(readFileSync(new URL('./world-time-sites.json', import.meta.url), 'utf8'))
const origin = `https://${sites.main.domain}`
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
  // Older releases only have the pages that existed when they were built.
  const active = Object.values(sites).filter(({ entry }) => !ROLLBACK || files[entry])
  if (!files[sites.main.entry]) throw new Error('Missing home page')
  for (const { domain, entry, control } of active) {
    const site = `https://${domain}`
    if (!files[entry]) throw new Error(`Missing entry: ${entry}`)
    if (site !== origin) {
      const path = entry.replace(/index\.html$/, '')
      const legacy = await fetch(`${origin}/${path}?check=1`, {
        signal: AbortSignal.timeout(12_000), redirect: 'manual',
      })
      if (legacy.status !== 301 || legacy.headers.get('location') !== `${site}/?check=1`) {
        throw new Error(`Incorrect redirect for ${path}`)
      }
    }
    await verifySite(site, entry, commit, files)
    const dom = render(site)
    if (!dom.includes('<canvas') || !dom.includes(`aria-label="${control}"`) || dom.includes('role="alert"')) {
      throw new Error(`Rendering failed on ${site}`)
    }
    for (const target of active) {
      if (target.domain !== domain && !dom.includes(`href="https://${target.domain}/"`)) {
        throw new Error(`Missing link from ${domain} to ${target.domain}`)
      }
    }
  }
  console.log(`Verified ${active.length} rendered sites, navigation links and redirects`)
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
