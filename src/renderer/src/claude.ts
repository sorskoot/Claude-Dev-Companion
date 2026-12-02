import type { InjectionKey } from 'vue'

export interface AskOptions {
  /**
   * The pull request the prompt is about. It only ever goes into a session of that same pull request (a new one is
   * started when there is none), so it never lands in the session of another one.
   */
  pr?: number
  /** Always start a new Claude session with this tab title, instead of reusing an open one. */
  newSession?: string
}

/**
 * Put text into the prompt of a Claude session (starting one if needed). It only fills in the prompt;
 * the user reviews it and presses Enter.
 */
export type AskClaude = (text: string, opts?: AskOptions) => Promise<void>

export const askClaudeKey: InjectionKey<AskClaude> = Symbol('askClaude')
