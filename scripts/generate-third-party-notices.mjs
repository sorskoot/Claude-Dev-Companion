import { spawnSync } from 'node:child_process'
import { readFileSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDirectory = dirname(fileURLToPath(import.meta.url))
const projectRoot = resolve(scriptDirectory, '..')
const licenseFilePattern = /^(?:licen[cs]e|copying|notice)(?:$|[.-])/i

export function collectProductionDependencies(tree) {
  const dependencies = new Map()

  function visit(entries = {}) {
    for (const [name, entry] of Object.entries(entries)) {
      if (!entry.version || entry.missing) {
        throw new Error(`Could not resolve installed production dependency ${name}`)
      }

      dependencies.set(`${name}@${entry.version}`, { name, version: entry.version })
      visit(entry.dependencies)
    }
  }

  visit(tree.dependencies)
  return [...dependencies.values()].sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version))
}

function findInstalledPackage(lockfile, rootDirectory, name, version) {
  const modulesRoot = resolve(rootDirectory, 'node_modules')
  const modulesPrefix = `${modulesRoot}${sep}`

  for (const location of Object.keys(lockfile.packages)) {
    if (!location.startsWith('node_modules/')) continue
    const packageDirectory = resolve(rootDirectory, location)
    if (!packageDirectory.startsWith(modulesPrefix)) continue

    let metadata
    try {
      metadata = JSON.parse(readFileSync(join(packageDirectory, 'package.json'), 'utf8'))
    } catch {
      continue
    }

    if (metadata.name === name && metadata.version === version) {
      return { directory: packageDirectory, metadata }
    }
  }

  throw new Error(`Could not find installed package ${name}@${version} in package-lock.json`)
}

function getLicenseFiles(packageDirectory) {
  const files = []

  function visit(directory, relativeDirectory = '') {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (entry.name !== 'node_modules') visit(join(directory, entry.name), join(relativeDirectory, entry.name))
      } else if (entry.isFile() && licenseFilePattern.test(entry.name)) {
        files.push(join(relativeDirectory, entry.name))
      }
    }
  }

  visit(packageDirectory)
  return files.sort((a, b) => a.localeCompare(b))
}

function formatRepository(repository) {
  if (typeof repository === 'string') return repository
  if (repository && typeof repository.url === 'string') return repository.url
  return null
}

export function createThirdPartyNotices({ rootDirectory, lockfile, dependencies, overrides = {} }) {
  const sections = [
    'THIRD-PARTY NOTICES',
    'Generated from the installed production dependency tree. Do not edit by hand.',
    'License declarations are reproduced from package metadata or the version-specific evidence recorded in scripts/license-overrides.json.',
    ''
  ]

  for (const { name, version } of dependencies) {
    const packageDirectory = findInstalledPackage(lockfile, rootDirectory, name, version)
    const key = `${name}@${version}`
    const override = overrides[key]
    const declaredLicense = packageDirectory.metadata.license || override?.license

    if (!declaredLicense || declaredLicense === 'UNLICENSED') {
      throw new Error(`Missing usable license metadata for ${key}; inspect upstream and add a version-specific override if verified`)
    }
    if (override && packageDirectory.metadata.license && override.license !== packageDirectory.metadata.license) {
      throw new Error(`License override conflicts with package metadata for ${key}`)
    }

    const licenseFiles = getLicenseFiles(packageDirectory.directory)
    if (!licenseFiles.length) {
      throw new Error(`No license text found for ${key}; inspect upstream before packaging`)
    }

    const repository = formatRepository(packageDirectory.metadata.repository)
    sections.push(
      `${name}@${version}`,
      `Declared license: ${declaredLicense}`,
      `License evidence: ${override?.source ?? 'package metadata'}${override?.evidence ? ` (${override.evidence})` : ''}`,
      ...(repository ? [`Upstream repository: ${repository}`] : []),
      `Included license file${licenseFiles.length === 1 ? '' : 's'}: ${licenseFiles.map((file) => file.split(sep).join('/')).join(', ')}`,
      ''
    )

    for (const file of licenseFiles) {
      const text = readFileSync(join(packageDirectory.directory, file), 'utf8').replace(/\r\n/g, '\n').trimEnd()
      if (!text.trim()) throw new Error(`Empty license text in ${key}/${file}`)
      sections.push(`--- ${name}@${version}: ${file.split(sep).join('/')} ---`, text, '')
    }
  }

  return `${sections.join('\n').trimEnd()}\n`
}

function main() {
  const npmCli = process.env.npm_execpath
  if (!npmCli) throw new Error('Run this generator through npm run licenses so the installed npm CLI can be located')

  const result = spawnSync(process.execPath, [npmCli, 'ls', '--omit=dev', '--all', '--json'], {
    cwd: projectRoot,
    encoding: 'utf8',
    windowsHide: true
  })
  if (result.error) throw result.error
  if (result.status !== 0) {
    throw new Error(`npm ls could not resolve the production dependency tree:\n${result.stderr || result.stdout}`)
  }

  const lockfile = JSON.parse(readFileSync(join(projectRoot, 'package-lock.json'), 'utf8'))
  const overrides = JSON.parse(readFileSync(join(scriptDirectory, 'license-overrides.json'), 'utf8'))
  const dependencies = collectProductionDependencies(JSON.parse(result.stdout))
  const contents = createThirdPartyNotices({ rootDirectory: projectRoot, lockfile, dependencies, overrides })
  const output = join(projectRoot, 'build', 'THIRD-PARTY-NOTICES.txt')

  mkdirSync(dirname(output), { recursive: true })
  writeFileSync(output, contents, 'utf8')
  console.log(`Generated ${dependencies.length} production dependency notices at ${output}`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main()
}
