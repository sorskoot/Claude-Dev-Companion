import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { collectProductionDependencies, createThirdPartyNotices } from './generate-third-party-notices.mjs'

const temporaryDirectories = []

function addPackage(rootDirectory, name, version, metadata, licenses) {
  const packageDirectory = join(rootDirectory, 'node_modules', ...name.split('/'))
  mkdirSync(packageDirectory, { recursive: true })
  writeFileSync(join(packageDirectory, 'package.json'), JSON.stringify({ name, version, ...metadata }))
  for (const [file, contents] of Object.entries(licenses)) {
    writeFileSync(join(packageDirectory, file), contents)
  }
  return `node_modules/${name}`
}

function createFixture() {
  const rootDirectory = mkdtempSync(join(tmpdir(), 'third-party-notices-'))
  temporaryDirectories.push(rootDirectory)
  return rootDirectory
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) rmSync(directory, { recursive: true, force: true })
})

describe('third-party notice generation', () => {
  it('collects installed production packages once, preserving their versions', () => {
    const dependencies = collectProductionDependencies({
      dependencies: {
        alpha: {
          version: '1.0.0',
          dependencies: { shared: { version: '2.0.0' } }
        },
        beta: {
          version: '3.0.0',
          dependencies: { shared: { version: '2.0.0' } }
        }
      }
    })

    expect(dependencies).toEqual([
      { name: 'alpha', version: '1.0.0' },
      { name: 'beta', version: '3.0.0' },
      { name: 'shared', version: '2.0.0' }
    ])
  })

  it('includes every package-provided license text and applies only an exact-version metadata override', () => {
    const rootDirectory = createFixture()
    const lockfile = { packages: {} }
    const dualPath = addPackage(rootDirectory, 'dual', '1.0.0', { license: '(MIT OR Apache-2.0)' }, {
      LICENSE: 'MIT license text',
      'LICENSE-APACHE': 'Apache license text'
    })
    const khromaPath = addPackage(rootDirectory, 'khroma', '2.1.0', {}, { license: 'Khroma MIT license text' })
    const nodePtyPath = addPackage(rootDirectory, 'node-pty', '1.1.0', { license: 'MIT' }, {
      LICENSE: 'node-pty MIT license text'
    })
    const winptyLicense = join(rootDirectory, 'node_modules', 'node-pty', 'deps', 'winpty', 'LICENSE')
    mkdirSync(join(rootDirectory, 'node_modules', 'node-pty', 'deps', 'winpty'), { recursive: true })
    writeFileSync(winptyLicense, 'Nested bundled component license text')
    lockfile.packages[dualPath] = { version: '1.0.0' }
    lockfile.packages[khromaPath] = { version: '2.1.0' }
    lockfile.packages[nodePtyPath] = { version: '1.1.0' }

    const notices = createThirdPartyNotices({
      rootDirectory,
      lockfile,
      dependencies: [
        { name: 'dual', version: '1.0.0' },
        { name: 'khroma', version: '2.1.0' },
        { name: 'node-pty', version: '1.1.0' }
      ],
      overrides: { 'khroma@2.1.0': { license: 'MIT', source: 'published package evidence' } }
    })

    expect(notices).toContain('Declared license: (MIT OR Apache-2.0)')
    expect(notices).toContain('MIT license text')
    expect(notices).toContain('Apache license text')
    expect(notices).toContain('Declared license: MIT')
    expect(notices).toContain('Khroma MIT license text')
    expect(notices).toContain('deps/winpty/LICENSE')
    expect(notices).toContain('Nested bundled component license text')
  })

  it('fails when license metadata is missing without a verified override', () => {
    const rootDirectory = createFixture()
    const packagePath = addPackage(rootDirectory, 'unknown', '1.0.0', {}, { LICENSE: 'License text' })
    const lockfile = { packages: { [packagePath]: { version: '1.0.0' } } }

    expect(() => createThirdPartyNotices({
      rootDirectory,
      lockfile,
      dependencies: [{ name: 'unknown', version: '1.0.0' }]
    })).toThrow(/Missing usable license metadata/)
  })

  it('fails when an installed package has no license text', () => {
    const rootDirectory = createFixture()
    const packagePath = addPackage(rootDirectory, 'no-license-file', '1.0.0', { license: 'MIT' }, {})
    const lockfile = { packages: { [packagePath]: { version: '1.0.0' } } }

    expect(() => createThirdPartyNotices({
      rootDirectory,
      lockfile,
      dependencies: [{ name: 'no-license-file', version: '1.0.0' }]
    })).toThrow(/No license text found/)
  })
})
