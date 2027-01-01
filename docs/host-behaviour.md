# How the host behaves

What sweet-spot relies on about Claude Code that its documentation does not say, or says only in the types. Verified against Claude Code
2.1.294 to 2.1.296.

Each entry says how sure it is:

- **measured**: seen in a real session, with the date, the Claude Code version where it was recorded, and how it was seen
- **derived**: follows from something measured, not seen itself; it names what
- **assumed**: not seen; it names where it comes from (the types, the docs) or that nothing backs it
- **open**: not known

Each entry ends with what it means for a mod. The code says why it is built the way it is; this page says what the host does that the
why rests on.

Contents: [Events and their order](#events-and-their-order) · [Requests and turns](#requests-and-turns) · [`/clear` and the session](#clear-and-the-session) · [Loading](#loading) ·
[Reload](#reload) · [Commands](#commands) · [`$.model.fork`](#modelfork) · [`$.session.compact`](#sessioncompact) ·
[Idle compaction](#idle-compaction) · [Output](#output) · [Environment](#environment) · [Running more than one](#running-more-than-one) · [Inside the mod](#inside-the-mod) ·
[Testing inside the host](#testing-inside-the-host) · [Measuring again](#measuring-again) · [Open](#open)

## Events and their order

- **The stop comes before `turn.complete`.** `classic.Stop` arrives 4 to 5 ms before the `turn.complete` of the same turn. _Measured
  2026-10-08, version not recorded; live session, trace of every event, 10 of 10 turns._ A mod that judges at the stop does not yet know
  how the turn ended. sweet-spot pairs the two and judges once both are in (`pairing.ts`), in either order. `builtin-compact` is the one
  way that needs this order: see `$.session.compact` below.
- **Esc during a turn ends it as `aborted`, with no stop.** _Measured 2026-10-09, version not recorded; live session, Esc during the
  handoff's own turn and during an ordinary turn._ A mod that waits for a stop after Esc waits forever; only `turn.complete` says the turn
  is over.
- **A turn without `turn.complete`.** _Assumed not to happen._ If the host ever sends a stop and no end, sweet-spot does nothing for
  that turn.

## Requests and turns

Measured 2026-10-31, Claude Code 2.1.316; throwaway mod that logged `prompt.submit` (on entry and when `next(e)` resolved),
`turn.start` and `turn.complete` with their time, in a live session driven from a second terminal.

- **A prompt typed at rest starts its turn before `next(e)` resolves.** `prompt.submit` comes with `origin.kind: 'composer'` and no
  `turnId`; `turn.start` follows with the same `text`, and `next(e)` resolves 50 to 270 ms after it. _Measured, 5 of 5 prompts._ A mod
  that records a prompt after `next(e)` finds its turn already running.
- **A prompt typed over a turn resolves when it is queued, before that turn ends.** It carries the running turn's `turnId`, and
  `next(e)` resolved 0.3 s and 3 s after Enter, both times while the turn still ran. _Measured, 2 of 2._ What happens to it then
  depends on the turn:
  - Over a turn without a tool call, it waited: the turn ended with its own answer, and a new turn started with a `turn.start.text`
    equal to the typed `text`.
  - Over a turn with a tool call, it went into that turn: no turn of its own, and the turn's answer replied to both prompts.

  The moment `next(e)` resolves does not tell the two apart; a `turn.start` whose `text` equals the typed text does.

- **`turn.complete`'s `answer` is the last message alone.** In a turn that wrote a line, ran a tool and then answered, `answer` held only
  the answer after the tool, which is what the screen showed as the last answer. _Measured, 1 turn._
- **A typed skill command arrives as typed.** `origin.kind: 'composer'`, `command` with the skill's name, `text` the typed line; the
  `turn.start.text` of its turn is the expanded `<command-message>` form, so it does not equal the typed text. _Measured, 1 of 1._
- **A mod's commands and messages arrive as the plugin's.** A skill run through `$.command.run` arrives with
  `origin: { kind: 'plugin', name }` and `command` set; a `$.prompt.submit` with the same origin and no `isMeta`, its `turn.start.text`
  framed as "The <plugin> plugin sent a message". Called from a `command.run` hook, `$.prompt.submit` is refused with "called from a
  command.run hook, it would wait on the turn this hook is holding". _Measured, 1 of each._ `isMeta` was never seen; a mod cannot set it
  (`PromptSubmitArgs` leaves it out).
- **A local command raises no `prompt.submit`.** `/context` raised none, typed at rest or over a running turn. _Measured, 1 of each._

## `/clear` and the session

- **`/clear` starts the host's turn count over; the mod's state stays.** _Measured 2026-10-08, version not recorded; the fresh session
  reported turn 2 where the last attempt had been at turn 19._ A gap counted in turns alone would hold the next handoff back for many
  turns after a `/clear`, so sweet-spot's minimum gap ends after minutes or turns, whichever comes first.
- **The session id changes at once.** `$.session.id()` returns the fresh session right after `$.command.run('clear')` has returned.
  _Measured 2026-10-08, version not recorded; trace of the id before and after._ A mod can tell whether `/clear` did anything by
  comparing the id; the same id means it did not.
- **`/clear` and a submit at the pause run in that order, 29 ms apart.** _Measured 2026-10-08, version not recorded; timestamps in the
  debug log, two handoffs, 29 ms each._ A mod can clear and then submit without waiting in between.
- **A submit without `asUser` arrives as a plugin message** ("The sweet-spot plugin sent a message") and works as the first message
  of the fresh session. _Measured 2026-10-08, version not recorded; live handoffs._ The handoff does not pretend to be the user's words.
- **A background task survives `/clear`.** The process keeps running, and the fresh session reports it as running. _Measured
  2026-10-10, version not recorded; `sleep 1500` as a background task, then `/clear` by hand._ The work is not lost, but its result comes
  into a session that does not know what it was for; this is why sweet-spot postpones while work is running.
- **Text typed but not sent survives `/clear`.** It stays in the prompt field of the fresh session, neither sent nor mixed into the
  handoff. _Measured 2026-10-10, version not recorded; text typed during a handoff._ A mod need not hold back for a draft.
- **`/clear` runs from `$.clock.after(0)` after a `prompt.submit` hook dropped the message,** and the session id changes. The dropped
  text stays in the prompt. _Measured 2026-10-13, Claude Code 2.1.296; a throwaway mod that dropped a typed message and ran `/clear`
  from the timer._ A mod that carries a message into the fresh session clears it from the prompt afterwards, as the idle handoff does,
  but only while the prompt still holds exactly that message.
- **The old session stays in `/resume`.** After a handoff of the mod the old transcript file is still there in full under its own id,
  and `claude --resume` lists the old and the fresh session side by side. _Measured 2026-10-13, Claude Code 2.1.296; a real handoff of
  the mod._ Nothing of the old conversation is lost by a handoff.

## Loading

- **Only one plugin of a name gets its hooks.** When a checkout is loaded with `--plugin-dir` while another copy of the same name
  loads first (installed, or from another source), the host says "hooks module not loaded: another plugin of that name loads first" and
  the checkout's hooks do not run. _Measured 2026-10-10, Claude Code 2.1.296; headless `claude -p` with a second copy loaded._ Disable
  the other copy while working on a checkout.
- **A headless run lays down the types only while it watches plugin folders.** `claude --plugin-dir . -p …` writes
  `.claude-plugin/types/` when `CLAUDE_CODE_PLUGIN_DIR_WATCH=1` is set, and not without it; signing in plays no part. _Measured
  2026-10-10, Claude Code 2.1.294 and 2.1.296; fresh clone, empty config folder, no key: with the variable the types were there and
  `tsc` passed although the call ended with "Not logged in", without it there were none._ A mod's CI can type-check against each
  Claude Code version it runs without a secret.
- **`-p /exit` loads the mod and calls no model.** It answers "/exit isn't available in this environment.", ends with code 0 and lays down
  the types under the same condition. _Measured 2027-01-01, Claude Code 2.1.296 and 2.1.358 with an empty config folder, and 2.1.358
  signed in._ `docs/src/checks.sh` starts Claude Code this way.

## Reload

- **A change in `/config` reloads the mod.** The debug log says the options changed and the mod was reloaded, and the mod's state is
  gone. _Measured 2026-10-08, version not recorded; a setting changed during a live session, the debug log read after._ Anything a mod keeps in memory (here: the minimum gap, what `redeliver` can find, a handover moved back by `later` or asked for with `asap`, and a running
  countdown) ends with a setting change.
- **A reload during a handoff ends it without a word.** _Seen 2026-10-08 in the logs of a live session, version not recorded; what
  caused that reload is open._ A handoff cut off this way leaves the session as it was; the next pause past the threshold tries again,
  since the reload also cleared the minimum gap.
- **A reload during a countdown ends it without a handover.** _Measured 2026-10-11, Claude Code 2.1.296; a dry run with a 60 s
  countdown at 149361 tokens, a mod option changed in `settings.json` 20 s in. The host said the options changed and reloaded the mod,
  the band went away, and nothing followed the deadline: no "would hand over now", no line of the countdown ending._ The old module's
  timers go with it, and the new one starts without the countdown; the next pause past the threshold counts down again.
- **`/reload-plugins` does not call `register` again while the mod has not changed.** _Measured 2026-10-10, Claude Code 2.1.296; same
  timestamp before and after._ A value a mod reads once per load stays until Claude Code restarts; sweet-spot reads its log level at
  the start of every handler for this reason.

## Commands

### Running a command

- **`$.command.run` settles at once.** It returned `{}` after 18 ms; the turn the command starts ended about 9 seconds later. _Measured
  2026-10-08, Claude Code 2.1.294; throwaway mod, headless `claude -p`._ A mod cannot await a command's result; it has to wait for the
  end of the turn the command starts.
- **Two commands can share a short name.** The list held `handoff` (source `user`) beside `claude-mem:handoff` (source `plugin`).
  _Measured 2026-10-08, Claude Code 2.1.294; `$.command.list()` from a throwaway mod._ Compare the whole name, never a suffix.
- **A command cannot be run from a `command.run` hook.** The host refuses it: "it would wait on the turn this hook is holding … run it
  from a later event". _Measured 2026-10-08, Claude Code 2.1.294; throwaway mod, the error the host returned._ Start the command from a later event.
- **A stop is a hook the turn waits on.** _Derived from the refusal above for a command; measured for `$.session.compact` below._
  sweet-spot starts a handover only after the stop has returned.

### Permission prompts

- **A permission prompt in the command's turn holds it.** Without allow rules for what the command runs, the turn stops at a prompt
  until someone answers. _Measured 2026-10-09, version not recorded; live session started with project settings only, the handoff command of the project._
  A handover waits for the answer and says so once after 5 minutes; the README names the allow rules.
- **A compact is refused while that prompt is open,** with "$.session.compact: a turn is running (…); the conversation compacts between
  turns, so call it from turn.complete or later". _Seen 2026-11-09, Claude Code 2.1.319, and 2026-12-27, 2.1.358: live handovers
  whose command waited at a prompt past the 5 minutes the mod then allowed. Measured again 2027-01-01, 2.1.358, with the same mod._
  So no fallback to `builtin-compact` can take over from a turn that still runs, and the mod waits for it.
- **Esc at that prompt ends the turn as an ordinary answer,** not as `aborted`, with an empty answer. _Measured 2026-10-09, version not
  recorded; Esc at the prompt in the same session. Seen again 2026-10-10, Claude Code 2.1.296, with what `tool.call` returns._ The
  `tool.call` of the command's tool returns, after 3.4 s, `isError: true` with a text that begins "The user doesn't want to proceed with
  this tool use." (no `deny`, no `classic.PostToolUseFailure`; before it `classic.PermissionRequest`; then `turn.complete` with
  `reason: answer`). "No" gives the same. "No" with a hint typed after Tab adds "To tell you how to proceed, the user said: …" and the
  model goes on. A deny rule answers after 15 ms with "Permission to use Bash with command touch … has been denied.", with no
  `classic.PermissionRequest`, and the model answers on. sweet-spot reads the decline from that text (`USER_REJECTED` in `handoff.ts`)
  in a `tool.call` hook while the command's turn runs, and cancels when no file was written because of it; a rule's denial falls back.
  If the host changes the words, the decline goes unseen and Esc falls back as it did before.
- **Answering `classic.PermissionRequest` with `{ decision: { behavior: 'deny', interrupt: true } }` ends the command's turn at once.**
  The turn ended 25 to 40 ms later, with no prompt left open; the tool returned `isError` with the text of the user's decline, and
  `turn.complete` came with `reason: answer` and an empty answer, not `aborted`. _Measured 2026-10-13, Claude Code 2.1.296; a command
  run from `$.clock.after` whose tool call hit an `ask` rule, two runs._ While the idle handoff is written nobody can answer a prompt,
  so sweet-spot turns it down this way and writes the handoff itself.

### Commands typed during an answer

- **A command typed while an answer runs waits for the stop and the end of the turn.** Its `command.run` came 39 ms after
  `turn.complete`, which came after `classic.Stop`. _Measured 2026-10-10, Claude Code 2.1.296; throwaway mod that logged the three
  events with their time, a slash command typed during a long answer._ A pause is judged before such a command runs, so a command that
  should change how that pause is judged has to be `immediate`.
- **An `immediate` command runs while the answer goes on.** Its `command.run` entered and returned during the answer, about 1.2 s
  before `classic.Stop`, and the turn still ended in `answer`; `$.session.usage()` there gave the size after the last finished answer.
  _Measured 2026-10-10, Claude Code 2.1.296; the same mod with `immediate: true`._
- **Ctrl+Enter on a waiting command ends the answer.** The prompt offers "ctrl+enter to send now"; it ended the turn as `aborted`, with
  no `classic.Stop`, and ran the command 42 ms later. _Measured 2026-10-10, Claude Code 2.1.296; the same mod without `immediate`._

### Digits and the prompt

- **A digit in an empty prompt raises `prompt.edit` first and `ui.press` about 0.4 s later.** With a band `Button` on `hotkey="1"`, the
  edit read `text: ""`, `key: { key: "1" }`, `inputText: "1"`; the press came 405 and 407 ms after it in two runs, and the prompt stayed empty
  (`$.prompt.read()` 700 ms after the edit gave `""`). With text in the prompt the digit is typed, no press follows. At the edit the two
  cases look alike; `$.prompt.read()` after the delay tells them apart. _Measured 2026-10-11, Claude Code 2.1.296; throwaway mod with a
  `plain` Button in `AbovePrompt` and hooks on `prompt.edit` and `ui.press`._
- **The terminal draws a `plain` band `Button` on `hotkey="1"` as `1: <label>`.** _Assumed: the types of `Button` say a plain one is
  drawn as the hotkey in the accent color, a colon and the label (`1: Yes`); the digit measurement above did not record the drawing._
  The countdown's band leaves the key out of its text and counts it in its width (`bandOf` in `countdown.ts`), and the README shows the
  line that way. If the host draws it differently, the key goes unseen or the band runs one or two cells off.
- **A digit does not reach the band while a dialog is open.** With the `/model` picker open, a `1` selected the picker's first row; no
  `prompt.edit` and no `ui.press` came. _Measured 2026-10-11, Claude Code 2.1.296; the same mod, the `/model` picker only (a permission
  prompt was not tried)._ Pressing the digit there changed the saved default model of the machine.
- **`$.prompt.read()` returns the draft at the pause.** A draft typed while an answer ran read back whole in `classic.Stop` and in
  `turn.complete` (`{ text, cursor }`), and `{ text: "", cursor: 0 }` when nothing was typed. _Measured 2026-10-11, Claude Code 2.1.296;
  the same mod._ A prompt suggestion shown in grey is not a draft: it read `""`.
- **What raises `prompt.edit`:** typing, pasting, a cursor move (`start` equal to `end`, `inputText: ""`, `key: { key: "left" }`) and a
  deletion (`ctrl+u`: `start 0`, `end 1`, `inputText: ""`). **What does not:** recalling the history with the up arrow, accepting a prompt
  suggestion with Tab, and `$.prompt.fill` (called by the mod itself). After each of the three the prompt held text and no event had come;
  the next edit's `text` carried it. _Measured 2026-10-11, Claude Code 2.1.296; the same mod._
- **`turn.start` comes without a typed prompt.** A background Bash task that finished after the answer raised `prompt.submit` and then
  `turn.start` with a `text` that begins `<task-notification>`, and a turn that ended in `answer`; no `prompt.edit`. A slash command that
  runs a skill raises `prompt.submit` with the command line and `turn.start` with `<command-message>…` as its text. _Measured 2026-10-11,
  Claude Code 2.1.296; the same mod, a task of `sleep 8` in the background._

### `immediate` commands at rest

- **An `immediate` command at rest starts a compact, a `/clear` or a user command only from a later event.** Called inside the
  `command.run` hook, `$.session.compact()` and `$.command.run` (for `clear` and for a skill) are refused by the host: "called from a
  command.run hook, it would … the turn this hook is holding … run it from a later event". With the same call made 300 ms later from
  `$.clock.after`, all three ran: the compact resolved with the summary messages after about 12 s, `/clear` ended the session
  (`session.end`, reason `clear`) and returned `{ text: "" }`, and the skill command returned `{}` at once and started a turn. _Measured
  2026-10-11, Claude Code 2.1.296; the same mod, the commands typed at the prompt with no answer running._
- **`$.model.fork` runs at rest, both from `$.clock.after` after an `immediate` command and inside the `command.run` hook.** Unlike the
  compact, `/clear` and a user command, the host does not refuse it in the hook. With no answer running and a warm cache, the call from
  `$.clock.after(300)` answered in 1.3 s and the one inside the hook in 2.7 s, both with `isAnswered: true`, the cache serving the whole
  prefix (68942 of 68945 input tokens read, none written). A cold cache stayed unmeasured: the prefix was still cached after 7 minutes
  without a call, so the entry lives longer than 5 minutes, and a model switch to empty it would change the saved default model.
  _Measured 2026-10-11, Claude Code 2.1.296; a throwaway mod with an `immediate` command, in a session over `herdr` that had answered once._
- **An `immediate` slash command raises `prompt.edit` and `command.run`, but not `prompt.submit`.** Sent from the history (arrow up) it
  is not measured; no `prompt.edit` is expected there, since history does not raise one. A mod that needs to notice such a command
  listens to `command.run`. _Measured 2026-10-11, Claude Code 2.1.296; the same mod, typed commands only._

### The band and a survey

- **A module value set in the `ui.render` hook works, the change to "survey present" was not triggered.** The first render reported
  `hasSurvey` as `undefined`, then `false`, the band showed the value, and no render loop followed. A survey never appeared in the
  runs (they show up at random, not after three compacts either), so the switch to "present" is unmeasured. _Measured 2026-10-11,
  Claude Code 2.1.296; the same mod._
- **A band can be drawn from a flag of the mod's own, with no countdown,** and `$.ui.invalidate('ui.render')` from a `prompt.edit`
  hook, after `next(e)`, draws it again at every key. _Measured 2026-10-13, Claude Code 2.1.296; a throwaway mod._ The band of the idle
  handoff relies on it.

## `$.model.fork`

- **`$.model.fork` without an answer returns `{ isAnswered: false, reason }`,** not `null`. The reasons the mod knows are `MODEL_FORK_REASONS`
  in `handoff.ts`; any other is shown as the host gave it. _Measured 2026-10-09, version not recorded; handoffs through
  `$.model.fork` with the command missing._ A mod has to read `isAnswered`, not test for `null`.
- **A `$.model.fork` call cannot be cancelled.** _Assumed: its types offer no way._ sweet-spot limits the wait and ignores an answer
  that comes late; after the timeout the call keeps running in the background, which is harmless.
- **A `$.model.fork` call reads the session's cache entry and keeps it for another hour.** 55 minutes after the end of a turn it read
  112971 of the 112976 input tokens from a one-hour cache; a return 57 minutes after that call still read the whole context from the
  cache (115227 read, 73 written). Without the call, the return 62 minutes after the turn wrote the session's own 66960 tokens again.
  _Measured 2026-10-12 and 2026-10-13, Claude Code 2.1.296; `claude-sonnet-5-5`, three sessions and a confirming run._ The command's
  turn does the same. The idle handoff counts on it, and checks it after every warm return.
- **A `$.model.fork` call does not call the advisor,** not even when asked to. _Measured 2026-10-23, Claude Code 2.1.309; a throwaway mod
  with an `immediate` command calling `$.model.fork`._
- **A tool a `$.model.fork` call tries is refused, and the call asks again.** Its `usage` is then the sum of both requests, the second
  reading what the first wrote, and the mod's `tool.call` hooks run for the attempt. With the handoff prompt the model tried no tool in two
  calls; asked to, it did in two. The session's context is the same before and after the call. _Measured 2026-10-23, Claude Code 2.1.309;
  the same throwaway mod._ The idle handoff checks such a usage by what its first request read.
- **A `$.model.fork` call from a timer raises no turn events,** neither `turn.start`, `turn.step`, `turn.complete` nor `classic.Stop`,
  and Claude Code's status line does not count it: its cache expiry still shows the end of the last turn plus an hour. _Measured
  2026-10-13, Claude Code 2.1.296; the same runs._ What arrives while such a call runs comes from the person or from elsewhere.
- **`turn.step` comes once per request of the main loop,** with `index` from 0 at the start of the turn and `usage` with the four token
  counts. The split into five-minute and one-hour writes is only in the transcript. _Measured 2026-10-13, Claude Code 2.1.296._ The
  start of a step is when the cache was last read; the step with index 0 of a fresh session gives the baseline.
- **A request with a server tool inside it reports the sum of its passes.** With the advisor the request runs the executor, the advisor
  and the executor again; the `usage` of its step is the sum of both executor passes, with no `iterations`, and `serverToolUses` lists the
  call. `$.session.usage().context` counts the last pass only, as `usage.iterations` in the transcript shows. One call sums two passes,
  two calls sum three. _Measured 2026-10-22, Claude Code 2.1.308; again 2026-10-23, 2.1.309; `claude -p --advisor` with a throwaway mod
  on `turn.step`._ The mod tells a sum by the usage against the context after the step.
- **While a step runs, `$.session.usage().context` is still the previous request's.** Before the first step of a session it has no
  `tokens`, before each later one it holds the context of the step before, and only once `next(e)` has returned does it hold the new one.
  _Measured 2026-10-23, Claude Code 2.1.309; a throwaway mod that read the context before and after `yield* next(e)`._
- **At the end of a turn the transcript can still lack the turn's answer.** The two answer entries of the first request of a fresh session
  carried times 0.21 s and 0.08 s before the mod's log line of its read at the end of the turn, and the read found no write in the file;
  the file holds both. _Measured 2026-10-17, Claude Code 2.1.302; one live session through herdr, read through `--debug-file`._ A later
  turn is no different: its answer was missing at the end of the step, at `classic.Stop` and at `turn.complete`, and was there five
  seconds after the stop. _Measured 2026-10-23, Claude Code 2.1.309._ The mod reads the transcript once more five seconds later, and
  again at the next turn, while it holds no answer.

## `$.session.compact`

All entries measured 2026-10-10, Claude Code 2.1.296; a throwaway mod with hooks on `classic.Stop`, `turn.complete`, `turn.start` and
`prompt.submit` that called `$.session.compact()` and wrote outcome and time to `$.ui.log`, read through `--debug-file`; a second
throwaway mod for the veto. Interactive runs through tmux, from the veto on through herdr.

- **From `classic.Stop` the host refuses the call,** also through `$.clock.after(0)` from there: "session.compact: called from a
  classic.Stop hook, it would compact under the turn this hook is holding; call it from a later event (turn.complete) (host check)". From
  a `$.clock.after(0)` in `turn.complete` the call goes through. sweet-spot judges only once the stop and the end of its turn are both
  in, and the stop comes first, so `judge` runs in the handler of `turn.complete` and `builtin-compact` calls `$.session.compact` at once.
  If `turn.complete` ever came before the stop, the host would refuse; that is a failure at stage `compact`, and the fallback takes over.
- **Headless (`-p`, SDK) refuses every call,** from `turn.complete` too: "$.session.compact: not available in a headless (-p / SDK)
  session yet: compaction here runs inside a turn (a /compact prompt); catch it and carry on". No special case in the mod.
- **Interactive from `turn.complete` works** and resolves with `{ messages: [...] }` after 14.6 s at about 65000 tokens (9.7 to 14.6 s
  over the runs). The `SessionStart:compact` hooks run.
- **The time a compact takes grows with the context:** about 15 s at 65000 tokens, 56.5 s at 408000 (2026-10-10, 2.1.296). The next
  pause read 130016 tokens, the compacted session plus the turn that followed. The mod sets no time limit and waits for the call.
- **A compact is refused while a turn is in flight:** "$.session.compact: a turn is in flight; the conversation compacts between turns".
  Seen once with two subagents running, 45 s before the same call went through with one still running, so the rule is not simply "no
  subagent". The cause is open. The emergency brake asks despite running work, so it can meet the refusal; that is a failure at stage
  `compact` like any other.
- **A reload takes the mod's state, not the compact:** reloaded 2 s after the ask, the compact still finished, but the mod said nothing
  and set no mark. Only a mod under development is reloaded while it works.
- **Esc 3.5 s after the call rejects it** with "$.session.compact: Compaction canceled." and leaves the session as it was. sweet-spot
  looks for "Compaction canceled." in the rejection (`COMPACT_CANCELLED` in `handoff.ts`) and cancels; no other way hands over after
  Esc. If the host changes the words, Esc becomes an ordinary refusal and the fallback runs after the cancel. Checked with the mod itself,
  Esc at 147659 tokens with a fallback set: cancelled, no fallback, no handoff.
- **A veto by another mod resolves with `{ skip: 'probe veto' }` after 9 ms;** the compact does not run, and the event carries
  `trigger: "plugin"`.
- **A compact another hook answers is still marked in the transcript.** A throwaway mod answered `/compact` with the last four of its
  messages and did not call `next(e)`. The debug log read "a hook's 4 messages stand (hooked by …); core never ran", no hook beneath it
  ran, and the transcript held a `compact_boundary` entry with `trigger: "manual"` afterwards; the `PostCompact` and
  `SessionStart:compact` hooks of the settings ran too. After the entry the host wrote the kept messages again, with the attachments and
  the context of the `SessionStart:compact` hooks: 36 KB for four short messages. _Measured 2026-10-17, Claude Code 2.1.302; the host's
  compact while idle answered this way is not measured._ sweet-spot reads the entry when the idle handoff comes due (`compactedSince`), in
  a transcript too large to read whole from where the pause began.
- **Typing during the compact is held by the host itself:** `prompt.submit` fires 33 ms after the compact resolves, then an ordinary
  turn follows. The mod's hold needs no case of its own for it.
- **The turn count and the session:** `$.session.turns()` went 1, 2, 3 (the compact counts as a turn, with no `turn.start` and no stop),
  and the session id stayed. `usage().context.tokens` was `undefined` right afterwards and 62739 at the next pause, against 67070 before.
  The minimum gap needs no special case, and `redeliver` sees the same session.
- **The first tool call after a compact reads the size the compact left.** `usage().context.tokens` at `turn.start` of the next turn was
  still `undefined`; at its first `tool.call` of the main loop it was 62699, the compacted session and the prompt, and at the pause after
  that turn, which read two files, 76984. Before and after `next(e)` gave the same value: the size counts the model call that asked for
  the tool, not its result. _Measured 2026-10-10, Claude Code 2.1.296; a copy of the mod that logged `usage()` at `turn.start` and around
  each `tool.call`, a compact at a low threshold, then a turn that read files._ The first look at a compact is therefore that call, not
  the pause, which already holds the whole turn.
- **An earlier measurement:** `/compact` as a prompt through `claude -p` took 25 s at 57662 tokens and left 8056.
- **Discarded: `/compact` through `$.command.run`** (11.4 s, answer `{}`). Success, Esc and (by the types) a hook's veto all come back as
  `{}`, so the mod could neither start the fallback nor tell a cancel; after Esc `/compact` stays in the input line, and the user's
  Enter would compact; and only `io.run` would be shared, since finding the file, reading it, `/clear` and the submit do not apply.

## Output

- **The host puts the mod's name in front of log lines and command replies.** _Measured 2026-10-08, version not recorded, from the
  lines in a live session; the menu entry 2026-10-10, Claude Code 2.1.296, from `/sweet-spot redeliver`._ A mod's own text must not start with its name, or the name shows twice.
- **Lines from `ui.log` written before `/clear` leave the screen;** the debug log keeps them. _Measured 2026-10-10, Claude Code
  2.1.296; throwaway mod: two lines, `/clear`, a third line,
  with `--debug-file`._ What a person should still see after a handoff has to be said in the fresh session.

## Environment

- **`$.env.get` reads the mod's own variable.** A changed `env` block in the settings takes effect from the next turn; a `.env` file
  is not read. _Measured 2026-10-10, Claude Code 2.1.296; throwaway mod reading the variable at session start and at
  each turn, set at launch and in `.claude/settings.local.json`._ A mod that wants a value changed mid-session must read it again, not once at
  load. CONTRIBUTING, Debugging, names the variable sweet-spot reads.
- **The name of the variable must be a literal at the call.** _Assumed: the types require it._ Read each variable by its own call, not
  through a helper that takes the name.

## Background tasks in the stop

- **Each task in `background_tasks` has `id`, `type`, `status`, `description`, and `command` for a shell task.** _Measured 2026-10-16,
  Claude Code 2.1.300 and 2.1.296; throwaway mod that wrote the raw list of each stop, `npm run dev` started with `run_in_background`._
  Both versions gave the same five fields: `{ "type": "shell", "status": "running", "description": "Start dev server in background",
"command": "npm run dev" }`. The host's types add that `command` is cut at 1000 characters with `... [+N chars]`; the mod reads only the
  part shown, and of that not the pipeline the cut ran through: what was cut off can end it (`| grep -m1 READY`, `-d`, the
  `:seed` of `dev:seed`).
- **Bare `vitest` ends in the background, `vitest --watch` does not.** _Measured 2026-10-16, Claude Code 2.1.301, Vitest 5.0.5; both
  started with `run_in_background` in a throwaway project._ A background task has no terminal: bare `vitest` had finished with exit code 0
  before the first stop, while `vitest --watch` was `running` at three stops in a row. The same in a shell with no terminal and stdin from
  `/dev/null`. So bare `vitest` is no standing task, and a script named `test:watch` that runs it is none either.

## Running more than one

- **Two Claude Code processes with the mod run side by side without trouble.** _Measured 2026-10-08 and 2026-10-09, version not
  recorded; test sessions ran beside a working session._ A mod that keeps its state in memory is per process; nothing is shared. Two
  handoffs at the same moment were not run.
- **The same session open twice shares one transcript.** `claude --resume <id>` in a second terminal while the first still runs wrote its
  turn to the same file, under the same `sessionId`, and its `/compact` left a `compact_boundary` entry there. The entry's
  `logicalParentUuid` points at the last entry of the session that compacted. _Measured 2026-10-17, Claude Code 2.1.302; two sessions in
  one folder, the transcript read after._

## Inside the mod

- **The host follows `$` only into functions of the file that declares `register`.** _Assumed._ This is why the calls on `$` live in
  `register.tsx` and the flow gets them as functions (`Io`); if it is wrong, that indirection can go.
- **The host checks type and `min` of each setting in `plugin.json` before it loads the mod.** _Assumed._ `config.ts` checks again. The
  test engine also refuses a value above `max` ("must be at most 60") and lets a fraction through to the mod. _Seen in `claude plugin test`,
  Claude Code 2.1.296; whether a real load does the same is not measured._
- **A hook that throws is skipped.** _Assumed: the types say so._ A mod whose read fails should catch it itself, or the work of that hook is lost.
- **A hook has 10 seconds.** _Assumed: the types say so (build 2.1.293)._ Long work, like a handoff, starts after the hook has
  returned.
- **`/clear` and a submit run only once the session is idle.** _Assumed: the types say so (build 2.1.293)._ The order at the pause is
  measured above.

## Testing inside the host

- **Tests under `hooks/` can import only relative paths and `claude-code`.** _Measured 2026-10-10, Claude Code 2.1.296; `claude plugin test` refused a module importing
  `node:fs` and one importing `plugin.json`._ Checks that read files run outside the host (`docs/src/check.py`).
- **A delayed call from the first turn does not fire headless.** `$.clock.after(0, …)` did not run, because the process ends with the
  turn. _Measured 2026-10-08, Claude Code 2.1.294; throwaway
  mod, headless `claude -p`._ In a headless test, await the call inside the hook.

## Idle compaction

Claude Code compacts a long session on its own while it sits idle, shortly before the prompt cache expires. It is in the build since at
least 2.1.295 and is switched on from the server, so it can appear without an update. Claude Code's changelog announces it for 2.1.299
("a 200K+ token conversation left idle for about 54 minutes is compacted before its one-hour prompt cache expires"), together with
`CLAUDE_CODE_IDLE_COMPACT_MIN_TOKENS` and `"idleCompaction": false`. The code is the same in 2.1.301 as in 2.1.300.

- **It compacts at minute 54 of a pause and comes before the idle handoff.** A session at 210158 tokens planned the idle handoff for 55
  minutes after its last request; 54 minutes after that request the host compacted the session itself (`trigger: "auto"`, 211993 to
  15314 tokens, 38 s) and added the line "Compacted while idle, before the prompt cache expired". The mod saw `session.compact`, ended
  the pause and had written nothing. _Measured 2026-10-15, Claude Code 2.1.300; a live session with the diagnostic lines at `debug`, the
  transcript and the mod's lines._ The same line is in transcripts of 2.1.295 and 2.1.296.
- **The session stays.** The session id and the transcript file stay, a `compact_boundary` entry marks the compact, and a few of the
  last messages are kept word for word. _Measured, same run._
- **When it fires.** At a fraction of the cache lifetime after the last activity, 0.9 by default (kept between 0.5 and 0.95), so minute
  54 with an hour of cache. Only with an hour of cache, a warm cache, auto-compact on, no newer request and rate limits not near. _Assumed:
  the 2.1.300 bundle says so._
- **From what size.** `CLAUDE_CODE_IDLE_COMPACT_MIN_TOKENS`, otherwise a value from the server, 200000 by default, never below 100000.
  The idle handoff starts at about 80000, so below the host's line it is the only one at work. _Assumed: the 2.1.300 bundle says so._
- **Switching it off.** The setting `idleCompaction: false` in `settings.json`; in the host's words, "Set to false to stop Claude Code
  from compacting a long conversation while the session is idle. Setting it to true does not turn idle compaction on." Turning
  auto-compact off stops it too. _Assumed: the 2.1.300 settings schema says so._
- **A second mode.** The bundle also has a mode that writes the summary ahead and puts it in only when you come back ("Compacted after
  an hour idle, using a summary written while you were away"). Whether the server switches it on for anyone is open.

- **A mod can stop it.** It reaches a mod as `session.compact` with `trigger: "auto"`, no `agentId`, while no turn runs. A hook that
  answers `{ skip }` leaves the session as it is, and the host does not try again in that pause. _Measured 2026-10-15, Claude Code
  2.1.300; a throwaway mod, a session at 181436 tokens with the lower bound set to 100000; the compact came 53:58 minutes after the last
  turn and left no `compact_boundary`._ No line of the host's showed the skip in the terminal.
- **The lower bound is read when it fires.** A mod's `$.env.set('CLAUDE_CODE_IDLE_COMPACT_MIN_TOKENS', …)` during the session moves it:
  set to 100000000 after the first turn, a session at 146604 tokens was not compacted, while a second session with the same setup was.
  _Measured 2026-10-15, Claude Code 2.1.300; same throwaway mod, both sessions side by side._
- **Not where an organisation manages Claude Code.** There the `session.compact` hooks of a plugin the person installed do not run, so
  a mod cannot stop it. _Assumed: `claude plugin validate` says so for every `session.compact` hook._
- **What a mod can read.** `idleCompaction` through `$.settings.read()` and the environment variable through `$.env.get`; the server's
  value it cannot see. _Assumed: the 2.1.300 types._

What sweet-spot does with it: it lets the compaction run, and the compaction ends the idle handoff's pause, as any compact does. The
mod does not answer `{ skip }`, so the person's settings decide (`threshold`, `idleCompaction`).

## Measuring again

When the version the mod is developed against goes up (the first entry of the CI matrix), these measurements are taken again, because
the core rests on them:

- the order of the stop and the end of the turn
- `/clear` and the session
- `command.run`
- `$.session.compact`, with Esc, whose refusal reads "Compaction canceled."
- the words the host uses for a declined permission (the start of the tool result that `USER_REJECTED` in `handoff.ts` looks for)

For the last exchanges:

- what a prompt typed over a turn does, and when its `next(e)` resolves (under Requests and turns)
- `turn.complete`'s `answer` against the last answer on screen
- the origins of a typed prompt, a typed skill command, a mod's `$.command.run` and `$.prompt.submit`, and that a local command raises no `prompt.submit`

For the countdown:

- a digit in an empty prompt comes as `prompt.edit` before its `ui.press` (measured, under Commands)
- the history, Tab on a suggestion and `$.prompt.fill` fill the prompt with no `prompt.edit` (measured, under Commands)
- a value written in the `ui.render` hook when a survey comes up or goes (the write is measured, the change to "survey present" is not)
- a compact raises no `session.end` (derived, not measured: see Open)

For the idle handoff:

- the host's idle compaction: the minute it fires, its lower bound, `idleCompaction: false` keeping it off, a `{ skip }` stopping it,
  and `$.env.set` moving its lower bound
- a compact another hook answers with its own messages still leaving a `compact_boundary` entry in the transcript

## Open

- An API error, `error` or `refusal` in the handoff's own turn.
- A `$.model.fork` call on a cold cache (what it costs and how long it takes). At a pause the cache has always been warm; at rest it was still warm after 7 minutes.
- How much a compact leaves at a high context (it was measured at about 65000 tokens).
- Two handoffs at the same moment.
- Whether the host puts the name in front of the lines that answer typing during a handoff, which carry it themselves.
- Whether `/reload-plugins` loads a changed mod and calls `register` again.
- What can reload the mod in a session nobody is watching.
- Whether a compact raises `session.end`. `SessionEndReason` in the types has no compact and the session id stays, so the countdown
  ends on `session.compact` itself; measured is only that a compact raises no `turn.start` and no stop.
- A survey coming up in the band while a countdown runs: the drawing reports `hasSurvey`, but no survey appeared in the runs.
