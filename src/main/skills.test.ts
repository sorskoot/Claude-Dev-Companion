import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { listAppSkills, skillsAddDir } from './skills'

const dirs: string[] = []
const makeBase = (): string => {
  const d = mkdtempSync(join(tmpdir(), 'cdc-skills-'))
  dirs.push(d)
  return d
}
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

describe('app skills', () => {
  it('finds nothing without a .claude/skills folder', () => {
    const base = makeBase()
    expect(listAppSkills(base)).toEqual([])
    expect(skillsAddDir(base)).toBeNull()
  })

  it('lists sub folders that have a SKILL.md, sorted', () => {
    const base = makeBase()
    const skills = join(base, '.claude', 'skills')
    mkdirSync(join(skills, 'b-skill'), { recursive: true })
    mkdirSync(join(skills, 'a-skill'), { recursive: true })
    mkdirSync(join(skills, 'empty'), { recursive: true })
    writeFileSync(join(skills, 'a-skill', 'SKILL.md'), '---\nname: a-skill\n---\n')
    writeFileSync(join(skills, 'b-skill', 'SKILL.md'), '---\nname: b-skill\n---\n')
    writeFileSync(join(skills, 'loose.md'), 'not a skill')
    expect(listAppSkills(base)).toEqual(['a-skill', 'b-skill'])
    expect(skillsAddDir(base)).toBe(base)
  })
})
