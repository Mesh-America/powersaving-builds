// Build catalog.json, a MeshCore provider catalog (Mesh America provider-api-spec), from this
// repository's newest releases. Every board is named exactly as the official MeshCore catalog names
// it (boards.json), so its firmware folds into the existing device tile; the run fails rather than
// publish a name the official catalog does not have.
//
//   node scripts/gen-catalog.mjs            write catalog.json
//   GITHUB_TOKEN=... raises the GitHub API rate limit (the workflow passes it).
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const REPO = process.env.GITHUB_REPOSITORY || 'Mesh-America/powersaving-builds'
const OFFICIAL_URL = 'https://flasher.meshcore.io/config.json'
// Versions offered per board: the newest release first. Older ones stay so a target that failed
// to build this week still has last week's files.
const KEEP_RELEASES = 3

export const DESCRIPTION =
  'PowerSaving is MeshCore firmware from IoTThinks, optimized for lower power use. It works the same ' +
  'as MeshCore. These files are built weekly by Mesh America from IoTThinks’ public source and are ' +
  'not official IoTThinks releases.'

// role token in the PlatformIO env name -> standard role. Longest first.
const ROLES = [
  ['companion_radio_ble', 'companionBle'],
  ['companion_radio_usb', 'companionUsb'],
  ['room_server', 'roomServer'],
  ['repeater', 'repeater'],
]

// Manufacturer of a board that is not an official device, from the start of its name. A board this
// does not cover fails the run, so a new target gets a real manufacturer, never a made-up one.
const MAKER_BY_PREFIX = [
  ['lilygo', 'lilygo'],
  ['heltec', 'heltec'],
  ['rak', 'rak'],
  ['seeed', 'seeed'],
  ['xiao', 'seeed'],
  ['wio', 'seeed'],
  ['elecrow', 'elecrow'],
  ['thinknode', 'elecrow'],
  ['gat562', 'gat-iot'],
  ['ikoka', 'ikoka'],
  ['mke', 'mke'],
  ['meshnology', 'meshnology'],
]
// Names for makers the official catalog does not define.
const EXTRA_MAKERS = {
  'gat-iot': { name: 'GAT-IoT' },
  ikoka: { name: 'Ikoka' },
  mke: { name: 'MKE' },
  meshnology: { name: 'Meshnology' },
}

/** One release file name -> { board, role, variant, version, mcu, fileType, title }, or null. */
export function parseAsset(name) {
  const m = name.match(/^(.*)-PowerSaving(\d+(?:\.\d+)*)(.*)\.(bin|uf2|zip)$/)
  if (!m) return null
  const [, head, version, suffix, ext] = m
  let mcu, fileType, title
  if (ext === 'bin') {
    mcu = 'esp32'
    if (/freshInstall-merged/.test(suffix)) [fileType, title] = ['flash-wipe', 'Full install (erase + flash)']
    else if (/upgrade/.test(suffix)) [fileType, title] = ['flash-update', 'Update (keep settings)']
    else return null
  } else if (ext === 'zip') [mcu, fileType, title] = ['nrf52', 'flash', 'Install / update (DFU)']
  else [mcu, fileType, title] = ['nrf52', 'download', 'UF2 (manual drag-and-drop)']

  const lower = head.toLowerCase()
  for (const [token, role] of ROLES) {
    const i = lower.indexOf('_' + token)
    if (i < 0) continue
    const variant = head.slice(i + 1 + token.length).replace(/^_+/, '').replace(/_+$/, '')
    return { board: head.slice(0, i), role, variant, version: `PowerSaving${version}`, mcu, fileType, title }
  }
  return null
}

/** Newest first, comparing the numeric parts of "PowerSaving18.1213". */
export function compareVersions(a, b) {
  const pa = a.replace(/^PowerSaving/, '').split('.').map(Number)
  const pb = b.replace(/^PowerSaving/, '').split('.').map(Number)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pb[i] ?? -1) - (pa[i] ?? -1)
    if (d) return d
  }
  return 0
}

const makerFromName = (name) => {
  const n = name.toLowerCase().replace(/[^a-z0-9]/g, '')
  for (const [prefix, key] of MAKER_BY_PREFIX) if (n.startsWith(prefix)) return key
  return null
}

/**
 * The catalog for `releases` ([{ tag_name, html_url, assets: [{ name, browser_download_url }] }],
 * newest first), `aliases` (boards.json) and `official` (the official config.json). Pure; throws on
 * anything that must not be published.
 */
export function buildCatalog({ releases, aliases, official }) {
  const officialByName = new Map(official.device.map((d) => [d.name, d]))
  const skip = new Set(aliases._skip || [])

  // Every alias must name an official device exactly, or the firmware would land on a new tile.
  const badAliases = []
  for (const [board, v] of Object.entries(aliases)) {
    if (board.startsWith('_')) continue
    if (board in (aliases._names || {})) badAliases.push(`${board} is in both boards.json and _names`)
    for (const n of Array.isArray(v) ? v : [v]) if (!officialByName.has(n)) badAliases.push(`${board} -> "${n}"`)
  }
  if (badAliases.length)
    throw new Error(`boards.json names devices the official catalog does not have:\n  ${badAliases.join('\n  ')}`)

  // Official devices that split a role into display and "[no display]" builds: PowerSaving has one
  // build per role, so it is offered under both.
  const noDisplay = new Map()
  for (const d of official.device) {
    const roles = new Set((d.firmware || []).filter((f) => /\[no display\]/i.test(f.subTitle || '')).map((f) => f.role))
    if (roles.size) noDisplay.set(d.name, roles)
  }

  // board -> { mcu, roles: Map(role:variant -> { role, variant, versions: Map(version -> {notes, files}) }) }
  const boards = new Map()
  const unparsed = []
  for (const rel of releases) {
    for (const a of rel.assets) {
      if (!/\.(bin|uf2|zip)$/.test(a.name)) continue
      const p = parseAsset(a.name)
      if (!p) {
        unparsed.push(a.name)
        continue
      }
      if (skip.has(p.board)) continue
      if (!boards.has(p.board)) boards.set(p.board, { mcu: p.mcu, roles: new Map() })
      const b = boards.get(p.board)
      if (p.mcu === 'esp32') b.mcu = 'esp32'
      const key = `${p.role}:${p.variant}`
      if (!b.roles.has(key)) b.roles.set(key, { role: p.role, variant: p.variant, versions: new Map() })
      const r = b.roles.get(key)
      if (!r.versions.has(p.version)) r.versions.set(p.version, { notes: rel.html_url, files: [] })
      r.versions.get(p.version).files.push({ type: p.fileType, name: a.name, url: a.browser_download_url, title: p.title })
    }
  }
  if (!boards.size) throw new Error('no release file could be parsed; refusing to write an empty catalog')

  // An official alias first; then `_names`, the display name of a board that is not an official device
  // (the name other providers already use, so the tiles merge); else the board name itself.
  const names = aliases._names || {}
  const targetNames = (board) => {
    const a = aliases[board]
    if (a !== undefined) return Array.isArray(a) ? a : [a]
    return [names[board] || board.replace(/_/g, ' ')]
  }
  // One device per tile name; boards that share a tile get their board name as the subtitle.
  const groups = new Map()
  for (const [board, b] of [...boards.entries()].sort())
    for (const name of targetNames(board)) {
      if (!groups.has(name)) groups.set(name, [])
      groups.get(name).push({ board, b })
    }

  const device = []
  const newTiles = []
  const problems = []
  const makersUsed = new Set()
  for (const [name, members] of groups) {
    const types = new Set(members.map((m) => m.b.mcu))
    const off = officialByName.get(name)
    if (types.size > 1) problems.push(`"${name}": boards ${members.map((m) => m.board).join(', ')} are different chip types`)
    if (off && off.type !== members[0].b.mcu)
      problems.push(`"${name}": official type is ${off.type}, these files are ${members[0].b.mcu}`)
    const maker = off ? off.maker : makerFromName(name)
    if (!maker) problems.push(`"${name}" is not an official device and no manufacturer matches its name`)
    if (!off) newTiles.push(name)
    makersUsed.add(maker)

    const shared = members.length > 1
    const firmware = []
    for (const { board, b } of members)
      for (const r of b.roles.values()) {
        const version = {}
        for (const v of [...r.versions.keys()].sort(compareVersions)) version[v] = r.versions.get(v)
        const sub = shared ? [board.replace(/_/g, ' '), r.variant].filter(Boolean).join(' ') : r.variant
        firmware.push(sub ? { role: r.role, subTitle: sub, version } : { role: r.role, version })
        if (noDisplay.get(name)?.has(r.role))
          firmware.push({ role: r.role, subTitle: (sub ? sub + ' ' : '') + '[no display]', version })
      }
    device.push({ maker, name, type: members[0].b.mcu, firmware })
  }
  if (problems.length) throw new Error(`refusing to write the catalog:\n  ${problems.join('\n  ')}`)

  const maker = {}
  for (const k of [...makersUsed].sort()) maker[k] = official.maker?.[k] || EXTRA_MAKERS[k] || { name: k }
  return {
    catalog: {
      _generated: { source: REPO, releases: releases.map((r) => r.tag_name) },
      description: DESCRIPTION,
      maker,
      device,
    },
    newTiles,
    unparsed,
  }
}

async function getJson(url, headers = {}) {
  const res = await fetch(url, { headers: { 'User-Agent': 'powersaving-builds', ...headers } })
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`)
  return res.json()
}

async function main() {
  const token = process.env.GITHUB_TOKEN
  const gh = { Accept: 'application/vnd.github+json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }
  const all = await getJson(`https://api.github.com/repos/${REPO}/releases?per_page=30`, gh)
  const releases = all
    .filter((r) => !r.draft && !r.prerelease)
    .sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at))
    .slice(0, KEEP_RELEASES)
  if (!releases.length) throw new Error('no published release yet')
  const official = await getJson(OFFICIAL_URL)
  if (!Array.isArray(official.device)) throw new Error('the official catalog has no device list')
  const aliases = JSON.parse(readFileSync(join(ROOT, 'boards.json'), 'utf8'))

  const { catalog, newTiles, unparsed } = buildCatalog({ releases, aliases, official })
  writeFileSync(join(ROOT, 'catalog.json'), JSON.stringify(catalog, null, 2) + '\n')
  console.log(`catalog.json: ${catalog.device.length} devices from ${catalog._generated.releases.join(', ')}`)
  console.log(`  not official devices (own tiles): ${newTiles.length ? newTiles.join(', ') : 'none'}`)
  if (unparsed.length) console.log(`  files not parsed: ${unparsed.join(', ')}`)
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  main().catch((e) => {
    console.error(e.message || e)
    process.exit(1)
  })
