import { execFile } from 'node:child_process'

export interface RunOptions {
  cwd?: string
  timeoutMs?: number
  maxBuffer?: number
  env?: Record<string, string>
  /** Written to the process's stdin (for data too big or too free-form for an argument). */
  input?: string
}

export class CliError extends Error {
  constructor(
    message: string,
    readonly kind: 'not-found' | 'timeout' | 'too-large' | 'exit',
    readonly stderr = '',
    readonly exitCode: number | null = null,
    readonly stdout = ''
  ) {
    super(message)
    this.name = 'CliError'
  }
}

/**
 * Runs git/gh without a shell: arguments are passed as an array, so branch names or paths
 * can never be interpreted as shell syntax.
 */
export function run(
  cmd: 'git' | 'gh',
  args: string[],
  opts: RunOptions = {}
): Promise<{ stdout: string; stderr: string }> {
  return exec(cmd, args, opts, 'utf8')
}

/** Like `run`, but stdout comes back as the raw bytes (for binary files such as images). */
export async function runBytes(cmd: 'git' | 'gh', args: string[], opts: RunOptions = {}): Promise<Buffer> {
  return (await exec(cmd, args, opts, 'buffer')).stdout
}

function exec<E extends 'utf8' | 'buffer'>(
  cmd: 'git' | 'gh',
  args: string[],
  opts: RunOptions,
  encoding: E
): Promise<{ stdout: E extends 'buffer' ? Buffer : string; stderr: string }> {
  type Out = { stdout: E extends 'buffer' ? Buffer : string; stderr: string }
  return new Promise<Out>((resolve, reject) => {
    const child = execFile(
      cmd,
      args,
      {
        cwd: opts.cwd,
        windowsHide: true,
        encoding,
        timeout: opts.timeoutMs ?? 30_000,
        maxBuffer: opts.maxBuffer ?? 20 * 1024 * 1024,
        env: {
          ...process.env,
          GIT_TERMINAL_PROMPT: '0',
          GIT_OPTIONAL_LOCKS: '0',
          GH_PROMPT_DISABLED: '1',
          GH_NO_UPDATE_NOTIFIER: '1',
          NO_COLOR: '1',
          ...opts.env
        }
      },
      (error, stdout, stderr) => {
        if (!error) return resolve({ stdout, stderr: String(stderr) } as Out)
        const e = error as NodeJS.ErrnoException & { killed?: boolean; code?: string | number }
        if (e.code === 'ENOENT') {
          return reject(new CliError(`${cmd} is not installed or not on PATH`, 'not-found'))
        }
        if (e.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') {
          return reject(new CliError(`${cmd} output is too large`, 'too-large'))
        }
        if (e.killed) {
          return reject(new CliError(`${cmd} timed out`, 'timeout'))
        }
        const err = String(stderr)
        const detail = (err || (encoding === 'utf8' ? String(stdout) : '') || e.message).trim()
        const out = encoding === 'utf8' ? String(stdout) : ''
        reject(new CliError(detail || `${cmd} failed`, 'exit', err, typeof e.code === 'number' ? e.code : null, out))
      }
    )
    // A process that exits without reading stdin breaks the pipe; its exit code is what gets reported.
    child.stdin?.on('error', () => undefined)
    child.stdin?.end(opts.input)
  })
}

export const git = (cwd: string, args: string[], opts: RunOptions = {}) => run('git', args, { cwd, ...opts })
export const gh = (cwd: string, args: string[], opts: RunOptions = {}) => run('gh', args, { cwd, ...opts })
export const gitBytes = (cwd: string, args: string[], opts: RunOptions = {}) => runBytes('git', args, { cwd, ...opts })
export const ghBytes = (cwd: string, args: string[], opts: RunOptions = {}) => runBytes('gh', args, { cwd, ...opts })
