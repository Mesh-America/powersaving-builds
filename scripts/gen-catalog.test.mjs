// node --test scripts/
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseAsset, compareVersions, buildCatalog } from './gen-catalog.mjs'

test('parses each file kind, role and variant', () => {
  assert.deepEqual(parseAsset('Heltec_v3_repeater-PowerSaving18.1213-freshInstall-merged.bin'), {
    board: 'Heltec_v3', role: 'repeater', variant: '', version: 'PowerSaving18.1213',
    mcu: 'esp32', fileType: 'flash-wipe', title: 'Full install (erase + flash)',
  })
  assert.equal(parseAsset('Heltec_v3_repeater-PowerSaving18.1213-upgrade.bin').fileType, 'flash-update')
  assert.equal(parseAsset('RAK_4631_repeater-PowerSaving18.1213.zip').fileType, 'flash')
  assert.equal(parseAsset('RAK_4631_repeater-PowerSaving18.1213.uf2').fileType, 'download')
  const v = parseAsset('Ikoka_Nano_nRF_30dBm_repeater-PowerSaving18.1213.zip')
  assert.equal(v.board, 'Ikoka_Nano_nRF_30dBm')
  const c = parseAsset('heltec_v4_companion_radio_ble_ps-PowerSaving18.1213-upgrade.bin')
  assert.deepEqual([c.board, c.role, c.variant], ['heltec_v4', 'companionBle', 'ps'])
  assert.equal(parseAsset('Xiao_C6_repeater_-PowerSaving18.1213-upgrade.bin').variant, '')
  assert.equal(parseAsset('Heltec_v3_repeater-PowerSaving18.1213.bin'), null) // raw .bin is not offered
  assert.equal(parseAsset('t1000e_sensor-PowerSaving18.1213.zip'), null)
  assert.equal(parseAsset('LICENSE-MeshCore.txt'), null)
})

test('orders versions newest first, across months and lines', () => {
  const vs = ['PowerSaving18.0105', 'PowerSaving18.1213', 'PowerSaving19.0102', 'PowerSaving18.1030']
  assert.deepEqual(vs.sort(compareVersions), ['PowerSaving19.0102', 'PowerSaving18.1213', 'PowerSaving18.1030', 'PowerSaving18.0105'])
})

const official = {
  maker: { heltec: { name: 'Heltec' }, rak: { name: 'RAK Wireless' } },
  device: [
    { name: 'Heltec V3', maker: 'heltec', type: 'esp32', firmware: [] },
    { name: 'Heltec T114', maker: 'heltec', type: 'nrf52', firmware: [{ role: 'repeater', subTitle: '[no display]' }] },
    { name: 'RAK WisBlock', maker: 'rak', type: 'nrf52', firmware: [] },
  ],
}
const rel = (tag, names) => ({
  tag_name: tag,
  html_url: `https://github.com/o/r/releases/tag/${tag}`,
  assets: names.map((name) => ({ name, browser_download_url: `https://github.com/o/r/releases/download/${tag}/${name}` })),
})

test('folds boards onto official names with official makers, and merges releases', () => {
  const { catalog, newTiles } = buildCatalog({
    official,
    aliases: { Heltec_v3: 'Heltec V3', Heltec_t114: 'Heltec T114', _skip: ['Odd_board'] },
    releases: [
      rel('b', ['Heltec_v3_repeater-PowerSaving18.1213-upgrade.bin', 'Heltec_t114_repeater-PowerSaving18.1213.zip', 'Odd_board_repeater-PowerSaving18.1213.zip']),
      rel('a', ['Heltec_v3_repeater-PowerSaving18.1206-upgrade.bin', 'Heltec_RareBoard_repeater-PowerSaving18.1206.zip']),
    ],
  })
  const v3 = catalog.device.find((d) => d.name === 'Heltec V3')
  assert.equal(v3.maker, 'heltec')
  assert.deepEqual(Object.keys(v3.firmware[0].version), ['PowerSaving18.1213', 'PowerSaving18.1206'])
  assert.equal(v3.firmware[0].version['PowerSaving18.1213'].notes, 'https://github.com/o/r/releases/tag/b')
  // a role the official device splits is offered under the [no display] choice too
  const t114 = catalog.device.find((d) => d.name === 'Heltec T114')
  assert.deepEqual(t114.firmware.map((f) => f.subTitle), [undefined, '[no display]'])
  // a board with no alias is its own tile under its real maker, and is reported
  assert.deepEqual(newTiles, ['Heltec RareBoard'])
  assert.equal(catalog.device.find((d) => d.name === 'Heltec RareBoard').maker, 'heltec')
  assert.ok(!catalog.device.some((d) => /odd/i.test(d.name)))
  assert.deepEqual(Object.keys(catalog.maker), ['heltec'])
})

test('a non-official board takes its _names display name and real maker', () => {
  const { catalog, newTiles } = buildCatalog({
    official,
    aliases: { _names: { MKE_s3: 'MKE S3' } },
    releases: [rel('a', ['MKE_s3_repeater-PowerSaving18.1213-upgrade.bin'])],
  })
  assert.deepEqual(newTiles, ['MKE S3'])
  assert.equal(catalog.device[0].maker, 'mke')
  assert.deepEqual(catalog.maker, { mke: { name: 'MKE' } })
})

test('two boards on one tile become one device, labelled by board', () => {
  const { catalog } = buildCatalog({
    official,
    aliases: { RAK_4631: 'RAK WisBlock', RAK_3401: 'RAK WisBlock' },
    releases: [rel('a', ['RAK_4631_repeater-PowerSaving18.1213.zip', 'RAK_3401_repeater-PowerSaving18.1213.zip'])],
  })
  assert.equal(catalog.device.length, 1)
  assert.deepEqual(catalog.device[0].firmware.map((f) => f.subTitle).sort(), ['RAK 3401', 'RAK 4631'])
})

test('refuses names, types and makers that would break the catalog rules', () => {
  const releases = [rel('a', ['Heltec_v3_repeater-PowerSaving18.1213-upgrade.bin'])]
  assert.throws(() => buildCatalog({ official, releases, aliases: { Heltec_v3: 'Heltec v3' } }), /official catalog does not have/)
  assert.throws(() => buildCatalog({ official, releases, aliases: { Heltec_v3: 'RAK WisBlock' } }), /official type is nrf52/)
  assert.throws(
    () => buildCatalog({ official, aliases: {}, releases: [rel('a', ['Acme_X_repeater-PowerSaving18.1213.zip'])] }),
    /no manufacturer matches/
  )
  assert.throws(() => buildCatalog({ official, aliases: {}, releases: [rel('a', ['notes.txt'])] }), /empty catalog/)
})
