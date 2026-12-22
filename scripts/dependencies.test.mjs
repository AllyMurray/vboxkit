import assert from 'node:assert/strict'
import { test } from 'bun:test'
import { scanner } from './release-age-scanner.mjs'
import { lockGraph } from './lockfile.mjs'
import { findings, regressions } from './audit-dependencies.mjs'
import { checkBunVersion } from './check-bun-version.mjs'

test('the library and docs share one pinned runtime and a one-day release delay', async () => {
  checkBunVersion()
  for (const dir of ['.', 'docs-site']) {
    const { install } = Bun.TOML.parse(await Bun.file(dir + '/bunfig.toml').text())
    assert.equal(install.minimumReleaseAge, 86400)
    assert.equal(
      install.security.scanner,
      dir === '.' ? './scripts/release-age-scanner.mjs' : '../scripts/release-age-scanner.mjs',
    )
    assert.ok(lockGraph(await Bun.file(dir + '/bun.lock').text()).direct.length)
  }
})

test('audit distinguishes nested versions, scope increases and fixed packages', () => {
  const graph = lockGraph(
    JSON.stringify({
      workspaces: { '': { dependencies: { parent: '1' }, devDependencies: { dep: '1' } } },
      packages: {
        parent: ['parent@1.0.0', '', { dependencies: { dep: '2' } }],
        dep: ['dep@1.0.0', '', {}],
        'parent/dep': ['dep@2.0.0', '', {}],
      },
    }),
  )
  assert.deepEqual([...graph.runtime], ['parent', 'parent/dep'])
  const advisory = {
    url: 'https://github.com/advisories/GHSA-abcd-1234-abcd',
    severity: 'high',
    vulnerable_versions: '<2',
  }
  const dev = findings(graph, { dep: [advisory] })
  assert.equal(dev.size, 1)
  assert.equal(regressions(dev, dev).length, 0)
  assert.equal(regressions(new Map(), dev).length, 1)
  graph.runtime.add('dep')
  const runtime = findings(graph, { dep: [advisory] })
  assert.equal(regressions(dev, runtime).length, 1)
  assert.equal(regressions(runtime, dev).length, 0)
  assert.throws(() => findings(graph, { dep: [{}] }))
})

test('frozen installs reject fresh releases and missing publication times', async () => {
  const registry = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: () =>
      Response.json({
        time: {
          '1.0.0': new Date(Date.now() - 48 * 3_600_000).toISOString(),
          '1.0.1': new Date().toISOString(),
        },
      }),
  })
  try {
    const packages = ['1.0.0', '1.0.1', '1.0.2'].map((version) => ({
      name: 'probe',
      version,
      tarball: new URL('probe/-/probe-' + version + '.tgz', registry.url).href,
    }))
    const findings = await scanner.scan({ packages })
    assert.equal(findings.length, 2)
    assert.ok(findings.every((finding) => finding.level === 'fatal'))
    assert.ok(findings.some((finding) => finding.description.includes('probe@1.0.1')))
    assert.ok(findings.some((finding) => finding.description.includes('probe@1.0.2')))
  } finally {
    registry.stop(true)
  }
})
