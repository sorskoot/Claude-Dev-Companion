import { app } from 'electron'
import { release } from 'node:os'
import { CliError, gh } from './cli'
import { FEEDBACK_BODY_MAX, FEEDBACK_REPO, FEEDBACK_TITLE_MAX, type FeedbackKind } from '../shared/api'

const LABEL: Record<FeedbackKind, string> = { bug: 'bug', idea: 'enhancement' }

/** The issue text: what the user wrote, plus which build it came from (useful for a bug). */
export function issueBody(description: string, version: string, os: string): string {
  const text = description.trim()
  return `${text ? `${text}\n\n` : ''}---\n_Filed from Claude Dev Companion ${version} on ${os}_`
}

/** Create an issue in the app's own repository with the gh CLI (the user's gh login). Returns the issue URL. */
export async function createFeedbackIssue(kind: FeedbackKind, title: string, description: string): Promise<string> {
  if (kind !== 'bug' && kind !== 'idea') throw new Error('Choose bug or idea')
  if (typeof title !== 'string' || typeof description !== 'string') throw new Error('Invalid input')
  const t = title.trim()
  if (!t) throw new Error('Give the issue a title')
  if (t.length > FEEDBACK_TITLE_MAX) throw new Error(`The title is too long (max ${FEEDBACK_TITLE_MAX} characters)`)
  if (description.length > FEEDBACK_BODY_MAX) throw new Error(`The description is too long (max ${FEEDBACK_BODY_MAX} characters)`)
  const body = issueBody(description, app.getVersion(), `Windows ${release()}`)
  const base = ['issue', 'create', '--repo', FEEDBACK_REPO, '--title', t, '--body', body]
  const create = async (args: string[]) => (await gh(process.cwd(), args)).stdout.trim().split(/\s+/).pop() ?? ''
  try {
    return await create([...base, '--label', LABEL[kind]])
  } catch (e) {
    // A repository without that label should still get the issue.
    if (e instanceof CliError && e.kind === 'exit' && /label/i.test(e.message)) return create(base)
    throw e
  }
}
