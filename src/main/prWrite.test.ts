import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CliError, gh } from './cli'
import { approvePr, mergePr } from './prWrite'
import type { ApproveRequest, MergeRequest } from '../shared/api'

// gh is always faked here: these tests must never reach GitHub.
vi.mock('./cli', async (original) => ({ ...(await original<typeof import('./cli')>()), gh: vi.fn() }))

const HEAD = 'a'.repeat(40)
const READY = {
  state: 'OPEN',
  author: { login: 'someone' },
  isDraft: false,
  mergeable: 'MERGEABLE',
  mergeStateStatus: 'CLEAN',
  reviewDecision: 'APPROVED',
  baseRefName: 'main',
  headRefOid: HEAD
}
const REPO = {
  owner: { login: 'octo' },
  name: 'repo',
  mergeCommitAllowed: false,
  squashMergeAllowed: true,
  rebaseMergeAllowed: true,
  viewerDefaultMergeMethod: 'SQUASH',
  viewerPermission: 'ADMIN',
  deleteBranchOnMerge: false
}

let view: object
let repo: object
let writeError: Error | null
const fake = vi.mocked(gh)

beforeEach(() => {
  view = READY
  repo = REPO
  writeError = null
  fake.mockReset()
  fake.mockImplementation(async (_cwd, args) => {
    if (args[0] === 'pr' && args[1] === 'view') return { stdout: JSON.stringify(view), stderr: '' }
    if (args[0] === 'repo') return { stdout: JSON.stringify(repo), stderr: '' }
    if (args[0] === 'api') {
      if (writeError) throw writeError
      return { stdout: '{}', stderr: '' }
    }
    throw new Error(`Unexpected gh call: ${args.join(' ')}`)
  })
})

/** The calls that change something on GitHub. */
const writes = () => fake.mock.calls.filter((c) => c[1][0] === 'api').map((c) => ({ args: c[1], body: JSON.parse(c[2]?.input ?? 'null') }))

const approve = (more: Partial<ApproveRequest> = {}) => approvePr('/ws', { number: 7, headRefOid: HEAD, comment: '', ...more })
const merge = (more: Partial<MergeRequest> = {}) => mergePr('/ws', { number: 7, headRefOid: HEAD, baseRefName: 'main', method: 'squash', ...more })

describe('approvePr', () => {
  it('approves the reviewed commit, without a body when there is no comment', async () => {
    await approve({ comment: '  \n' })
    expect(writes()).toEqual([
      { args: ['api', '--method', 'POST', 'repos/octo/repo/pulls/7/reviews', '--input', '-'], body: { event: 'APPROVE', commit_id: HEAD } }
    ])
  })

  it('sends the comment on stdin only, whatever it holds and however long it is', async () => {
    const comment = `@C:\\secret "quoted" $(whoami) & del *\n--admin\n${'x'.repeat(50_000)}`
    await approve({ comment })
    const [write] = writes()
    expect(write.body.body).toBe(comment)
    expect(write.args.join(' ')).not.toContain('secret')
  })

  it('refuses when the PR got new commits', async () => {
    view = { ...READY, headRefOid: 'b'.repeat(40) }
    await expect(approve()).rejects.toThrow(/new commits/)
    expect(writes()).toEqual([])
  })

  it('refuses a closed PR, a bad commit id, a bad number and a too long comment', async () => {
    view = { ...READY, state: 'MERGED' }
    await expect(approve()).rejects.toThrow(/merged/)
    view = READY
    await expect(approve({ headRefOid: '' })).rejects.toThrow(/commit/)
    await expect(approve({ number: -1 })).rejects.toThrow(/Invalid PR number/)
    await expect(approve({ comment: 'x'.repeat(65_537) })).rejects.toThrow(/too long/)
    expect(writes()).toEqual([])
  })

  it('shows what GitHub answered', async () => {
    const body = JSON.stringify({ message: 'Unprocessable Entity', errors: ['Review Can not approve your own pull request'] })
    writeError = new CliError('gh: Unprocessable Entity (HTTP 422)', 'exit', '', 1, body)
    await expect(approve()).rejects.toThrow('gh: Unprocessable Entity (HTTP 422)\nReview Can not approve your own pull request')
  })

  it('warns that a timed out write may have gone through', async () => {
    writeError = new CliError('gh timed out', 'timeout')
    await expect(approve()).rejects.toThrow(/may still have gone through/)
  })
})

describe('mergePr', () => {
  it('merges exactly the reviewed commit and does nothing else', async () => {
    await merge()
    expect(writes()).toEqual([
      { args: ['api', '--method', 'PUT', 'repos/octo/repo/pulls/7/merge', '--input', '-'], body: { sha: HEAD, merge_method: 'squash' } }
    ])
  })

  it.each([
    ['a draft', { isDraft: true }, /draft/],
    ['a closed PR', { state: 'CLOSED' }, /closed/],
    ['a conflict', { mergeable: 'CONFLICTING', mergeStateStatus: 'DIRTY' }, /conflicts/],
    ['a blocked PR, even for an admin', { mergeStateStatus: 'BLOCKED', reviewDecision: 'REVIEW_REQUIRED' }, /required review/],
    ['an outdated branch', { mergeStateStatus: 'BEHIND' }, /out of date/],
    ['an unknown state', { mergeable: 'UNKNOWN', mergeStateStatus: 'UNKNOWN' }, /still working/],
    ['new commits', { headRefOid: 'b'.repeat(40) }, /new commits/],
    ['another base branch', { baseRefName: 'release' }, /base branch changed to release/]
  ])('does not merge %s', async (_name, change, message) => {
    view = { ...READY, ...change }
    await expect(merge()).rejects.toThrow(message)
    expect(writes()).toEqual([])
  })

  it('refuses a method the repository does not allow, or one that does not exist', async () => {
    await expect(merge({ method: 'merge' })).rejects.toThrow(/does not allow/)
    await expect(merge({ method: 'admin' as never })).rejects.toThrow(/Unknown merge method/)
    expect(writes()).toEqual([])
  })

  it('refuses without write access', async () => {
    repo = { ...REPO, viewerPermission: 'READ' }
    await expect(merge()).rejects.toThrow(/permission/)
    expect(writes()).toEqual([])
  })

  it('does not run twice at the same time, and can run again afterwards', async () => {
    const first = merge()
    await expect(merge()).rejects.toThrow(/still running/)
    await first
    expect(writes()).toHaveLength(1)
    writeError = new CliError('gh: Head branch was modified (HTTP 409)', 'exit')
    await expect(merge()).rejects.toThrow(/Head branch was modified/)
    writeError = null
    await expect(merge()).resolves.toBeUndefined()
  })
})
