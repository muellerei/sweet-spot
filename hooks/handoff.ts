// The parts of a handoff through the user's own command that need no session: what to ask, where the file is, what the first message says.

import type { TaskSummary } from './pairing'

// The mod hands over at a size limit and not at the end of a piece of work, so the work is often in the middle of a task.
const MID_TASK =
  'This session is handed over because its context is large, often in the middle of a task. Cover everything the current task needs to carry on without reading it all again: the state of the work, the next step, the files it touches by path with what matters in each, and the decisions still open.'

// The command prints no path by itself; this is the request it gets as its argument: what the handoff has to cover, and the path line.
// The rule on the ending is said because a file named by `mktemp` gets none on macOS; it is said of the path, since the mod asks for nothing else.
export const ASK_FOR_PATH = `${MID_TASK} Only a path whose file name ends in .md is taken. End your final answer with one line: HANDOFF_PATH: <absolute path>`

const LINE = /^[\s>*_-]*HANDOFF_PATH:[ \t]*(.+?)\s*$/

// What the answer names is read by the mod, so it is held to an absolute markdown file that does not climb.
const usable = (path: string): boolean => /^(\/|[A-Za-z]:[\\/])/.test(path) && path.endsWith('.md') && !path.split(/[\\/]/).includes('..')

// Quotes, backticks and emphasis around the path, and a full stop after it, are the answer's prose and not part of the path.
const bare = (raw: string): string => raw.replace(/^[`'"*_]+|[`'"*_.]+$/g, '')

// The last usable line: an answer may quote the request before it gives the path.
export const handoffPath = (answer: string): string | undefined => {
  let found: string | undefined
  for (const line of answer.split('\n')) {
    const path = bare(LINE.exec(line)?.[1] ?? '')
    if (usable(path)) found = path
  }
  return found
}

export type Entry = { name: string; kind: string; mtimeMs: number; size: number }

// A handoff is a page or two; the limit only keeps a file that is not one from becoming the first message.
export const MAX_HANDOFF_BYTES = 200_000

// A file the answer names is checked against its entry in its directory: written since the command started, and of a size a handoff can be.
// Only a file that can be seen to fail is refused; one whose directory cannot be listed is let through.
export const unfit = (entry: Entry | undefined, file: string, since: number): { stage: 'path' | 'read'; reason: string } | undefined => {
  if (entry === undefined) return undefined
  if (entry.mtimeMs < since) return { stage: 'path', reason: `the handoff file ${file} was not written by this run` }
  if (entry.size > MAX_HANDOFF_BYTES) return { stage: 'read', reason: `the handoff file ${file} is too large (${entry.size} bytes)` }
  return undefined
}

// The first message with what the person typed while the handoff ran, so that nothing of it has to be sent on its own.
const TYPED_MEANWHILE = 'Typed while the handoff ran:'
// The message that came back after a long pause, and what followed it while the switch ran.
export const NEXT_MESSAGE = "The person's next message:"

export const withHeld = (message: string, held: readonly string[], heading = TYPED_MEANWHILE): string =>
  held.length === 0 ? message : `${message}\n\n${heading}\n${held.join('\n\n')}`

// What still runs when the handover begins, from the stop it was decided on: the standing tasks it did not wait for, and at the emergency
// brake the work it went past (empty otherwise). The fresh session cannot see the old one's tasks, and their results come to it.
export type Still = { standing: readonly TaskSummary[]; forced: readonly TaskSummary[] }

const STANDING = 'Still running from the previous session, not waited for because they are not expected to end by themselves:'
const FORCED = 'Still running, the handover did not wait for them; their results arrive here:'

// A shell task by its command, any other by its type and what Claude wrote it was for.
const taskLine = (t: TaskSummary) => `- ${t.type === 'shell' && t.command !== undefined ? t.command : `${t.type}: ${t.description}`} (task ${t.id})`

const section = (title: string, tasks: readonly TaskSummary[]) => (tasks.length === 0 ? [] : [[title, ...tasks.map(taskLine)].join('\n')])

// The last exchanges come after the handoff and before what still runs, which is the present and no history; what was typed meanwhile is
// added at the very end (`withHeld`), so that only it reads as the task at hand.
export const firstMessage = (handoff: string, still?: Still, exchanges = ''): string =>
  [
    `Handoff from the previous session. Read it and carry on with the next step.\n\n${handoff}`,
    ...(exchanges === '' ? [] : [exchanges]),
    ...section(STANDING, still?.standing ?? []),
    ...section(FORCED, still?.forced ?? []),
  ].join('\n\n')

// The prompt the internal handoff asks the model when the user has none of their own. The `$.model.fork` call sees the whole history, and a
// tool it tries is refused (docs/host-behaviour.md), so it only has to say what the next session needs; the length is a guide, and a prompt
// file of the user's can set another.
export const DEFAULT_PROMPT = [
  'Write a handoff for the session that takes over this work. It starts with no memory of this conversation and must be able to carry on from your text alone.',
  MID_TASK,
  'Write about 4,000 to 6,000 characters, in the language of the conversation; keep code, commands, paths and error messages as they are.',
  'Cover, in this order:',
  '1. Goal: what the work is for, and the ticket or spec it follows, if any.',
  '2. Repository: the path of the repository the next session should start in, not only where the files come from; a session carries the settings of its project (permissions, hooks, rules) into every repository it works in.',
  '3. State: what is done, what is under way, what is left.',
  '4. Decisions made, each with its reason.',
  '5. Attempts that failed, and why, so that they are not tried again.',
  '6. Next step: the one thing to do first.',
  '7. Open questions for the user.',
  '8. The end of the conversation, as close to word for word as you can: the last request, your last answer, and anything the user said that is not yet acted on.',
  '9. Suggested skills: the skills the new session should call for this work, by name.',
  'State facts only. Name files by their path. Leave out what the new session can read from the files itself. Write no greeting and no closing remarks.',
  'Redact secrets such as API keys, passwords and personal data; say that something was left out, not what it was.',
].join('\n')

// A directory as the host gives it may or may not end in a separator.
export const withoutTrailingSeparator = (dir: string): string => dir.replace(/[\\/]$/, '')

// Where the user's own prompt lives. The mod reads it and never writes it.
export const promptPath = (home: string): string => `${withoutTrailingSeparator(home)}/.claude/sweet-spot/handoff-prompt.md`

// A file that is missing, unreadable or blank leaves the prompt the mod brings.
export const promptFrom = (file: unknown): string => (typeof file === 'string' && file.trim() !== '' ? file.trim() : DEFAULT_PROMPT)

// `$.model.fork` cannot be cancelled, so the wait for it is limited here; an answer after the limit is not used.
export const MODEL_FORK_TIMEOUT_MS = 3 * 60_000

// What the host says when the user presses Esc during `$.session.compact`; it puts `$.session.compact:` in front, so the text is searched for
// in the refusal, not compared. A different wording makes Esc an ordinary refusal and the fallback runs after the cancel.
export const COMPACT_CANCELLED = 'Compaction canceled.' // host wording, measured 2.1.296

// How a tool result begins when the user pressed Esc or "No" at the permission prompt (a rule's denial reads differently). Searched for at the start
// of the result's text, which goes on with the host's own words, or with the user's hint. A different wording makes the decline unseen, and the
// run falls back after Esc as it did before.
export const USER_REJECTED = "The user doesn't want to proceed with this tool use." // host wording, measured 2.1.296

// What the model read and wrote for an answer: the share it read from the prompt cache says whether the cache was warm.
export type ModelForkUsage = { input_tokens: number; output_tokens: number; cache_read_input_tokens: number; cache_creation_input_tokens: number }

export type ModelForkAnswer = { isAnswered: true; text: string; usage?: ModelForkUsage } | { isAnswered: false; reason: string; status?: number | null }

type ModelForkUnanswered = Extract<ModelForkAnswer, { isAnswered: false }>

// The reasons `$.model.fork` gives nothing for that the mod knows, each in words for a person. The one list both the words and the log's kind read.
const MODEL_FORK_REASONS = {
  'nothing-to-fork': () => 'there is no conversation yet to write a handoff from',
  'api-error': answer => `the API failed${typeof answer.status === 'number' ? ` (status ${answer.status})` : ''}`,
  'empty-reply': () => 'the model replied with nothing',
  aborted: () => 'writing the handoff was aborted',
  timeout: () => `the model did not answer within ${MODEL_FORK_TIMEOUT_MS / 60_000} minutes`,
} satisfies Record<string, (answer: ModelForkUnanswered) => string>

const known = (reason: string): reason is keyof typeof MODEL_FORK_REASONS => Object.hasOwn(MODEL_FORK_REASONS, reason)

// The kind of reason an internal handoff gave nothing for, from a fixed set: a reason the mod does not know is the host's own words and stays out.
export const modelForkKind = (answer: ModelForkUnanswered): string => (known(answer.reason) ? answer.reason : 'other')

// What a `$.model.fork` call that gave no handoff says, in words for a person; a reason the mod does not know as the host gave it.
export const modelForkFailure = (answer: ModelForkUnanswered): string => (known(answer.reason) ? MODEL_FORK_REASONS[answer.reason](answer) : answer.reason)
