import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

const requiredJobs = ['Detect code changes', 'Typecheck, test, build', 'Dependency audit']

export function verifyRelease({ sha, ref, protectedRef, mainSha, runs, jobs }) {
  if (ref !== 'refs/heads/main' || protectedRef !== 'true') throw new Error('Release requires protected main')
  if (!sha || mainSha !== sha) throw new Error('Release commit is not the current main tip')
  const run = runs
    .filter((item) => item.head_sha === sha && item.head_branch === 'main' && item.event === 'push')
    .sort((a, b) => b.run_number - a.run_number)[0]
  if (!run || run.status !== 'completed' || run.conclusion !== 'success') {
    throw new Error('Latest main push CI for the exact release commit is not successful')
  }
  const runJobs = jobs(run.id)
  for (const name of requiredJobs) {
    if (!runJobs.some((job) => job.name === name && job.status === 'completed' && job.conclusion === 'success')) {
      throw new Error(`Required CI job did not succeed: ${name}`)
    }
  }
  return run.id
}

function api(path, paginate = false) {
  const args = ['api', path]
  if (paginate) args.push('--paginate', '--slurp')
  return JSON.parse(execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }))
}

function main() {
  const { GITHUB_REPOSITORY: repo, GITHUB_SHA: sha, GITHUB_REF: ref, GITHUB_REF_PROTECTED: protectedRef } = process.env
  if (!repo || !sha) throw new Error('Missing GitHub repository or release SHA')
  const mainSha = api(`repos/${repo}/git/ref/heads/main`).object.sha
  const pages = api(`repos/${repo}/actions/workflows/ci.yml/runs?branch=main&event=push&head_sha=${sha}&per_page=100`, true)
  const runId = verifyRelease({
    sha, ref, protectedRef, mainSha,
    runs: pages.flatMap((page) => page.workflow_runs),
    jobs: (id) => api(`repos/${repo}/actions/runs/${id}/jobs?per_page=100`, true).flatMap((page) => page.jobs)
  })
  console.log(`Verified main push CI run ${runId} for ${sha}`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main()
