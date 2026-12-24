import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

const pkg = JSON.parse(read('package.json'))
const bareName = pkg.name.split('/').pop()
const repo = pkg.repository.url.replace(/^git\+/, '').replace(/\.git$/, '')
const docs = ['README.md', 'CONTRIBUTING.md', 'CHANGELOG.md']

describe('docs match the published package', () => {
  test('examples import, install and run the scoped name', () => {
    const readme = read('README.md')
    const imports = [...readme.matchAll(/from '([^'.][^']*)'/g)].map((m) => m[1])
    const own = imports.filter((name) => !name.startsWith('node:'))
    expect(own.length).toBeGreaterThan(0)
    expect(new Set(own)).toEqual(new Set([pkg.name]))
    expect(readme).not.toMatch(new RegExp(`(npm install|npx) ${bareName}\\b`))
  })

  test('links to this project point at the repository in package.json', () => {
    expect(pkg.bugs.url).toBe(`${repo}/issues`)
    expect(pkg.homepage).toBe(`${repo}#readme`)
    for (const path of docs) {
      const links = read(path).match(new RegExp(`https://github\\.com/[^/\\s]+/${bareName}\\b`, 'g')) ?? []
      for (const link of links) expect(link, path).toBe(repo)
    }
  })

  test('no byte-order mark and no garbled characters', () => {
    for (const path of docs) {
      expect(read(path), path).not.toMatch(/\uFEFF|\u00C3|\u00C2|\u00E2[\u0080-\u20FF]/)
    }
  })

  test('the changelog covers the current version', () => {
    expect(read('CHANGELOG.md')).toContain(`## ${pkg.version}`)
  })
})
