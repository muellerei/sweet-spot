import { expect } from 'claude-code/testing'

import { ASK_FOR_PATH, firstMessage } from './handoff'
import {
  commandTurnEnds,
  DRY_RUN,
  endTurn,
  FILE,
  hostWith,
  LIVE,
  NO_GAP,
  NOTES,
  reachThreshold,
  sessionWith,
  startSession,
  startTurn,
  stop,
  typeInto,
  withMod,
  type SessionWorld,
  type TestEngine,
  MINUTE,
  DUE,
  HANDED,
  failure,
  fellBack,
  INTERNAL_HANDOFF_ALSO_FAILED,
  modTest,
  methods,
  ANSWERED,
  PENDING,
} from './test-support'

// The handoff through the user's own command, with the dry run off: the command runs as a turn of its own, the end of that turn is
// awaited, the file it names is read, and the session is cleared and fed with it.

const RUN = `run handoff ${ASK_FOR_PATH}`
const NO_PATH = 'the answer names no handoff file'
const STILL_RUNNING =
  'the handoff command is still running after 5 minutes, the handover waits for it: a permission prompt may need your answer, Esc cancels the handover'

type World = SessionWorld

modTest('a due handoff runs the command, waits for its turn, reads the file, clears and submits it as the first message', LIVE, async ($, on) => {
  const seen = withMod(on)
  const world = sessionWith(on)
  const host = hostWith(on, { files: { [FILE]: NOTES } })
  await reachThreshold($, world)
  expect(host.steps).toEqual([RUN])
  await commandTurnEnds($, world, `All written.\nHANDOFF_PATH: ${FILE}`)
  expect(host.steps).toEqual([RUN, 'run clear', `submit ${firstMessage(NOTES)}`])
  expect(seen.logs).toEqual([DUE, HANDED])
  expect(seen.toasts).toEqual([DUE, HANDED])
})

modTest('the command is started after the stop has returned, not inside it', LIVE, async ($, on) => {
  withMod(on)
  const world = sessionWith(on)
  const host = hostWith(on)
  await startSession($)
  await startTurn($)
  await endTurn($)
  await stop($)
  expect(host.steps).toEqual([])
  await world.clock.settle()
  expect(host.steps).toEqual([RUN])
})

modTest('the dry run starts nothing', DRY_RUN, async ($, on) => {
  withMod(on)
  const world = sessionWith(on)
  const host = hostWith(on)
  await reachThreshold($, world)
  expect(host.steps).toEqual([])
})

modTest('the command named is the one run, although another ends in the same name', LIVE, async ($, on) => {
  withMod(on)
  const world = sessionWith(on)
  const host = hostWith(on, { commands: ['claude-mem:handoff', 'handoff'] })
  await reachThreshold($, world)
  expect(host.steps).toEqual([RUN])
})

modTest('without a command of that name nothing runs, and the reason is said', LIVE, async ($, on) => {
  const seen = withMod(on)
  const world = sessionWith(on)
  const host = hostWith(on, { commands: ['claude-mem:handoff', 'x:handoff'] })
  await reachThreshold($, world)
  expect(host.steps).toEqual([])
  expect(seen.logs).toEqual([
    DUE,
    fellBack('the command "handoff" does not exist'),
    failure(`the command "handoff" does not exist; ${INTERNAL_HANDOFF_ALSO_FAILED}`),
  ])
})

modTest('a stop before the end of its turn waits for that end, and the end is not the one the handoff awaits', LIVE, async ($, on) => {
  withMod(on)
  const world = sessionWith(on)
  const host = hostWith(on, { files: { [FILE]: NOTES } })
  await startSession($)
  await startTurn($, 't1')
  await stop($)
  await world.clock.settle()
  expect(host.steps).toEqual([])
  await endTurn($, 'answer', { answer: `HANDOFF_PATH: ${FILE}`, turnId: 't1' })
  await world.clock.settle()
  expect(host.steps).toEqual([RUN])
  await commandTurnEnds($, world, `HANDOFF_PATH: ${FILE}`)
  expect(host.steps).toEqual([RUN, 'run clear', `submit ${firstMessage(NOTES)}`])
})

modTest('the promise of the command settling is not its end: only the end of the following turn goes on, and a subagent ends none', LIVE, async ($, on) => {
  withMod(on)
  const world = sessionWith(on)
  const host = hostWith(on, { files: { [FILE]: NOTES } })
  await reachThreshold($, world)
  await world.clock.advance(MINUTE)
  expect(host.steps).toEqual([RUN])
  await startTurn($, 't2')
  await endTurn($, 'answer', { agentId: 'agent-1', answer: `HANDOFF_PATH: ${FILE}`, turnId: 'a1' })
  await world.clock.settle()
  expect(host.steps).toEqual([RUN])
})

modTest("the end of a turn that is not the command's is not the end awaited", LIVE, async ($, on) => {
  withMod(on)
  const world = sessionWith(on)
  const host = hostWith(on, { files: { [FILE]: NOTES } })
  await reachThreshold($, world)
  await startTurn($, 't2')
  await endTurn($, 'answer', { answer: 'Not the handoff.', turnId: 't9' })
  await world.clock.settle()
  expect(host.steps).toEqual([RUN])
  await endTurn($, 'answer', { answer: `HANDOFF_PATH: ${FILE}`, turnId: 't2' })
  await world.clock.settle()
  expect(host.steps).toEqual([RUN, 'run clear', `submit ${firstMessage(NOTES)}`])
})

// Nothing ties a file in the temp directory to the run: another session of the same user, or another user of a shared /tmp, may have
// written it, and a modification time set ahead passes any check against the start of the run.
modTest('without a path in the answer no handoff file in the temp directory is taken, however new', LIVE, async ($, on) => {
  const seen = withMod(on)
  const world = sessionWith(on)
  const host = hostWith(on, { files: { '/tmp/handoff-planted.md': 'not yours', '/tmp/handoff-new.md': NOTES } })
  await reachThreshold($, world)
  const now = world.clock.now()
  host.listing = [
    { name: 'handoff-planted.md', mtimeMs: Date.parse('2099-01-01') },
    { name: 'handoff-new.md', mtimeMs: now + 5 },
  ]
  await commandTurnEnds($, world, 'Written, but I forgot the line.')
  expect(host.steps).toEqual([RUN])
  // The internal handoff, the fallback method here, finds no conversation in the test host: the handover fails after it.
  expect(seen.logs.slice(0, 2)).toEqual([DUE, fellBack(NO_PATH)])
})

// Each of these leaves the session as it was and says why; a later stop, once the gap has passed, tries again.
const failing: [string, (host: ReturnType<typeof hostWith>) => void, (w: World, $: TestEngine) => Promise<void>, string, string[]][] = [
  [
    'the command does not start',
    host => host.failRun.push('handoff'),
    async () => {},
    'the command "handoff" did not start (no implementation for command.run)',
    [RUN],
  ],
  [
    'its turn is interrupted',
    () => {},
    async (w, $) => {
      await startTurn($, 't2')
      await endTurn($, 'aborted', { turnId: 't2' })
      await w.clock.settle()
    },
    "the command's turn was interrupted",
    [RUN],
  ],
  [
    'its turn fails',
    () => {},
    async (w, $) => {
      await startTurn($, 't2')
      await endTurn($, 'error', { turnId: 't2' })
      await w.clock.settle()
    },
    "the command's turn ended without an answer (error)",
    [RUN],
  ],
  [
    'its turn is refused',
    () => {},
    async (w, $) => {
      await startTurn($, 't2')
      await endTurn($, 'refusal', { turnId: 't2' })
      await w.clock.settle()
    },
    "the command's turn ended without an answer (refusal)",
    [RUN],
  ],
  [
    'its turn never starts',
    () => {},
    async w => {
      await w.clock.advance(5 * MINUTE)
    },
    "the command's turn did not start within 5 minutes",
    [RUN],
  ],
  ['no path is named and no file was written', () => {}, async (w, $) => commandTurnEnds($, w, 'Done, trust me.'), 'the answer names no handoff file', [RUN]],
  [
    'the file named cannot be read',
    () => {},
    async (w, $) => commandTurnEnds($, w, 'HANDOFF_PATH: /var/T/missing.md'),
    'the handoff file could not be read (sweet-spot: $.fs.read: no such file: /var/T/missing.md)',
    [RUN],
  ],
  ['the file is empty', host => (host.files[FILE] = ' \n'), async (w, $) => commandTurnEnds($, w, `HANDOFF_PATH: ${FILE}`), 'the handoff file is empty', [RUN]],
  [
    '/clear fails',
    host => {
      host.files[FILE] = NOTES
      host.failRun.push('clear')
    },
    async (w, $) => commandTurnEnds($, w, `HANDOFF_PATH: ${FILE}`),
    '/clear failed (no implementation for command.run), the session is as it was',
    [RUN, 'run clear'],
  ],
  [
    'the pending message cannot be kept',
    host => {
      host.files[FILE] = NOTES
      host.failStore.push(`set:${PENDING}`)
    },
    async (w, $) => commandTurnEnds($, w, `HANDOFF_PATH: ${FILE}`),
    'sweet-spot: $.store.set: store is down',
    [RUN],
  ],
]

// A handoff the command did not give is tried with the internal handoff next (the tests of that are in their own file); here the internal handoff gives nothing.
// An interrupted turn is the user's own stop and is said as a cancel.
const notReplaced = ['/clear fails', 'the pending message cannot be kept', 'its turn is interrupted']
for (const [name, arrange, act, own, steps] of failing) {
  const replaced = !notReplaced.includes(name)
  // A failure at /clear leaves the fallback nothing to try: it needs /clear too, and the reason says so.
  const reason = replaced ? `${own}; ${INTERNAL_HANDOFF_ALSO_FAILED}` : name === '/clear fails' ? `${own}; the fallback needs /clear too` : own
  modTest(`when ${name}, the session is left as it was, the reason is said, and a later stop tries again`, NO_GAP, async ($, on) => {
    const seen = withMod(on)
    const world = sessionWith(on)
    const host = hostWith(on)
    arrange(host)
    await reachThreshold($, world)
    await act(world, $)
    expect(host.steps).toEqual(steps)
    const ending = name === 'its turn is interrupted' ? 'cancelled, the session is as it was' : failure(reason)
    const said = replaced ? [DUE, fellBack(own), ending] : [DUE, ending]
    expect(seen.logs).toEqual(said)
    expect(seen.toasts).toEqual(said)
    host.failRun = []
    host.failStore = []
    await startTurn($, 't3')
    await endTurn($, 'answer', { turnId: 't3' })
    await stop($)
    await world.clock.settle()
    expect(host.steps.filter(s => s === RUN)).toHaveLength(2)
  })
}

modTest('a message that does not reach the fresh session says so and where the handoff is', LIVE, async ($, on) => {
  const seen = withMod(on)
  const world = sessionWith(on)
  const host = hostWith(on, { files: { [FILE]: NOTES }, dropSubmit: 'held' })
  await reachThreshold($, world)
  await commandTurnEnds($, world, `HANDOFF_PATH: ${FILE}`)
  expect(host.steps).toEqual([RUN, 'run clear', `submit ${firstMessage(NOTES)}`])
  expect(seen.logs).toEqual([DUE, failure(`the fresh session did not get the handoff (a hook dropped it: held); it is in ${FILE}`)])
})

modTest('a submit that throws says so in the same way', LIVE, async ($, on) => {
  const seen = withMod(on)
  const world = sessionWith(on)
  hostWith(on, { files: { [FILE]: NOTES }, rejectSubmit: true })
  await reachThreshold($, world)
  await commandTurnEnds($, world, `HANDOFF_PATH: ${FILE}`)
  expect(seen.logs).toEqual([DUE, failure(`the fresh session did not get the handoff (no implementation for prompt.submit); it is in ${FILE}`)])
})

modTest('a command turn that starts after the wait timed out starts nothing', LIVE, async ($, on) => {
  withMod(on)
  const world = sessionWith(on)
  const host = hostWith(on, { files: { [FILE]: NOTES } })
  await reachThreshold($, world)
  await world.clock.advance(5 * MINUTE)
  await commandTurnEnds($, world, `HANDOFF_PATH: ${FILE}`)
  expect(host.steps).toEqual([RUN])
})

// A permission prompt holds the command's turn until the person answers. While it runs the host refuses a compact, so no other way could take
// over, and the handoff it still writes is the one to use.
modTest("a command's turn that runs past 5 minutes is waited for, said once, and its handoff is handed over", LIVE, async ($, on) => {
  const seen = withMod(on)
  const world = sessionWith(on)
  const host = hostWith(on, { files: { [FILE]: NOTES } })
  await reachThreshold($, world)
  await startTurn($, 't2')
  await world.clock.advance(5 * MINUTE - 1)
  expect(seen.logs).toEqual([DUE])
  await world.clock.advance(1)
  expect(seen.logs).toEqual([DUE, STILL_RUNNING])
  expect(seen.toasts).toEqual([DUE, STILL_RUNNING])
  await world.clock.advance(60 * MINUTE)
  expect(host.steps).toEqual([RUN])
  await endTurn($, 'answer', { turnId: 't2', answer: `HANDOFF_PATH: ${FILE}` })
  await world.clock.settle()
  expect(host.steps).toEqual([RUN, 'run clear', `submit ${firstMessage(NOTES)}`])
  expect(host.modelForkPrompts).toEqual([])
  expect(seen.logs).toEqual([DUE, STILL_RUNNING, HANDED])
})

modTest('Esc after 5 minutes still cancels, and what was typed meanwhile goes in', LIVE, async ($, on) => {
  const seen = withMod(on)
  const world = sessionWith(on)
  const host = hostWith(on, { files: { [FILE]: NOTES } })
  await reachThreshold($, world)
  await startTurn($, 't2')
  await world.clock.advance(6 * MINUTE)
  await typeInto($, 'and the tests')
  await endTurn($, 'aborted', { turnId: 't2' })
  await world.clock.settle()
  expect(host.steps).toEqual([RUN, 'submit and the tests'])
  expect(seen.logs).toEqual([DUE, STILL_RUNNING, 'cancelled, the session is as it was'])
})

// The emergency brake hands over while a subagent runs, and that one can start a turn before the command does.
modTest("a subagent's turn that starts first is not taken for the command's: Esc cancels and nothing typed stays held", LIVE, async ($, on) => {
  const seen = withMod(on)
  const world = sessionWith(on)
  const host = hostWith(on, { files: { [FILE]: NOTES } })
  await reachThreshold($, world)
  await $.turn.start({ text: 'go', turnId: 'a1-t1', agentId: 'a1' } as never)
  await startTurn($, 't2')
  await typeInto($, 'and the tests')
  await endTurn($, 'aborted', { turnId: 't2' })
  await world.clock.settle()
  expect(host.steps).toEqual([RUN, 'submit and the tests'])
  expect(seen.logs).toEqual([DUE, 'cancelled, the session is as it was'])
})

// A session that ends under the command's turn (a /clear or /resume by hand) brings no end of that turn to wait for.
modTest("the end of the session ends the wait for the command's turn, and nothing typed stays held", LIVE, async ($, on) => {
  const seen = withMod(on)
  const world = sessionWith(on)
  const host = hostWith(on, { files: { [FILE]: NOTES } })
  await reachThreshold($, world)
  await startTurn($, 't2')
  await typeInto($, 'and the tests')
  await $.session.end({ reason: 'clear', sessionId: 'old', resume: { id: 'old' } })
  await world.clock.settle()
  expect(host.steps).toEqual([RUN, 'submit and the tests'])
  expect(seen.logs).toEqual([DUE, 'cancelled, the session is as it was'])
})

// The time limit of one wait must not reach into the next.
modTest('the time limit of a finished wait does not end the wait of the next handoff', NO_GAP, async ($, on) => {
  withMod(on)
  const world = sessionWith(on)
  const host = hostWith(on, { files: { [FILE]: NOTES } })
  await reachThreshold($, world)
  await commandTurnEnds($, world, `HANDOFF_PATH: ${FILE}`)
  await world.clock.advance(MINUTE)
  await stop($)
  await world.clock.settle()
  await world.clock.advance(4 * MINUTE)
  await commandTurnEnds($, world, `HANDOFF_PATH: ${FILE}`, 't3')
  expect(host.steps.filter(s => s === 'run clear')).toHaveLength(2)
})

modTest('a command that did not start leaves no wait behind for the next handoff', NO_GAP, async ($, on) => {
  withMod(on)
  const world = sessionWith(on)
  const host = hostWith(on, { files: { [FILE]: NOTES }, failRun: ['handoff'] })
  await reachThreshold($, world)
  host.failRun = []
  await world.clock.advance(MINUTE)
  await stop($)
  await world.clock.settle()
  await world.clock.advance(4 * MINUTE)
  await commandTurnEnds($, world, `HANDOFF_PATH: ${FILE}`)
  expect(host.steps.filter(s => s === 'run clear')).toHaveLength(1)
})

// The loop guard. A handoff that leaves the context where it was, or a fresh session that starts over the threshold, must not hand over
// again at every pause.
modTest('without the minimum gap a second handoff follows at the next pause', NO_GAP, async ($, on) => {
  withMod(on)
  const world = sessionWith(on)
  const host = hostWith(on, { files: { [FILE]: NOTES } })
  await reachThreshold($, world)
  await commandTurnEnds($, world, `HANDOFF_PATH: ${FILE}`)
  await stop($)
  await world.clock.settle()
  expect(host.steps.filter(s => s === RUN)).toHaveLength(2)
})

modTest('after a handoff the minimum gap holds the next one back, said once, until the minutes or the turns have passed', LIVE, async ($, on) => {
  const seen = withMod(on)
  const world = sessionWith(on)
  const host = hostWith(on, { files: { [FILE]: NOTES } })
  await reachThreshold($, world)
  await commandTurnEnds($, world, `HANDOFF_PATH: ${FILE}`)
  await stop($)
  await world.clock.settle()
  expect(host.steps.filter(s => s === RUN)).toHaveLength(1)
  expect(seen.logs).toEqual([DUE, HANDED, 'handoff postponed, the minimum gap since the last attempt has not passed, context 210000 tokens'])
  await world.clock.advance(10 * MINUTE)
  await stop($)
  await world.clock.settle()
  expect(host.steps.filter(s => s === RUN)).toHaveLength(2)
})

modTest('the stop that ends the command turn itself is no pause to act on, said nothing of, even with no gap', NO_GAP, async ($, on) => {
  const seen = withMod(on)
  const world = sessionWith(on)
  const host = hostWith(on, { files: { [FILE]: NOTES } })
  await reachThreshold($, world)
  await startTurn($, 't2')
  await stop($)
  await world.clock.settle()
  expect(host.steps).toEqual([RUN])
  expect(seen.logs).toEqual([DUE])
  await endTurn($, 'answer', { answer: `HANDOFF_PATH: ${FILE}`, turnId: 't2' })
  await world.clock.settle()
  expect(host.steps).toEqual([RUN, 'run clear', `submit ${firstMessage(NOTES)}`])
})

// The stop is a hook the turn waits on; nothing that goes wrong in the mod may keep the turn from ending.
modTest('a stop whose reading of the session fails still ends, says so once, and a later stop is judged afresh', LIVE, async ($, on) => {
  const seen = withMod(on)
  const world = sessionWith(on, { usageError: 'no usage' })
  const host = hostWith(on)
  await startSession($)
  await endTurn($)
  expect(await stop($)).toEqual({})
  expect(await stop($)).toEqual({})
  const line = 'could not check for a handoff (no implementation for session.usage)'
  expect(seen.logs).toEqual([line])
  world.usageError = undefined
  await stop($)
  await world.clock.settle()
  expect(host.steps).toEqual([RUN])
})

// What still runs is named in the first message of the fresh session: the standing tasks, which the handover did not wait for, and at the
// emergency brake the work it went past. Both lists come from the stop the handover was decided on.

const SERVER = { id: 'b1', type: 'shell', status: 'running', description: 'Start dev server', command: 'npm run dev' }
const BUILD = { id: 'b2', type: 'shell', status: 'running', description: 'Build', command: 'npm run build' }
const REVIEW = { id: 'a1', type: 'subagent', status: 'running', description: 'Review the diff' }
const STANDING = 'Still running from the previous session, not waited for because they are not expected to end by themselves:'
const FORCED = 'Still running, the handover did not wait for them; their results arrive here:'

const pauseWith = async ($: TestEngine, world: World, input: object) => {
  await startSession($)
  await startTurn($, 't1')
  await endTurn($, 'answer', { turnId: 't1' })
  await stop($, input)
  await world.clock.settle()
}

modTest(
  'the first message names a dev server that runs on, with its command and task, written by the mod',
  methods('internal-handoff', 'none'),
  async ($, on) => {
    withMod(on)
    const world = sessionWith(on)
    const host = hostWith(on, { modelFork: ANSWERED })
    await pauseWith($, world, { background_tasks: [SERVER, { ...BUILD, status: 'completed' }] })
    const text = `Handoff from the previous session. Read it and carry on with the next step.\n\n${ANSWERED.text}\n\n${STANDING}\n- npm run dev (task b1)`
    expect(host.steps).toEqual(['run clear', `submit ${text}`])
  },
)

modTest('through the command the list is the one of the decision, though the command turn reads another stop', LIVE, async ($, on) => {
  withMod(on)
  const world = sessionWith(on)
  const host = hostWith(on, { files: { [FILE]: NOTES } })
  await pauseWith($, world, { background_tasks: [SERVER] })
  await startTurn($, 't2')
  await stop($, { background_tasks: [{ ...SERVER, id: 'b9', command: 'tail -f other.log' }] })
  await endTurn($, 'answer', { answer: `HANDOFF_PATH: ${FILE}`, turnId: 't2' })
  await world.clock.settle()
  expect(host.steps).toEqual([RUN, 'run clear', `submit ${firstMessage(NOTES)}\n\n${STANDING}\n- npm run dev (task b1)`])
})

modTest('with no standing task running the first message is as it always was', methods('internal-handoff', 'none'), async ($, on) => {
  withMod(on)
  const world = sessionWith(on)
  const host = hostWith(on, { modelFork: ANSWERED })
  await pauseWith($, world, { background_tasks: [{ ...SERVER, status: 'killed' }] })
  expect(host.steps).toEqual(['run clear', `submit ${firstMessage(ANSWERED.text)}`])
})

modTest(
  'at the emergency brake the work it went past is named too, a subagent by its type and description',
  methods('internal-handoff', 'none'),
  async ($, on) => {
    withMod(on)
    const world = sessionWith(on, { tokens: 350_000 })
    const host = hostWith(on, { modelFork: ANSWERED })
    await pauseWith($, world, { background_tasks: [SERVER, BUILD, REVIEW] })
    const sections = `${STANDING}\n- npm run dev (task b1)\n\n${FORCED}\n- npm run build (task b2)\n- subagent: Review the diff (task a1)`
    expect(host.steps).toEqual(['run clear', `submit ${firstMessage(ANSWERED.text)}\n\n${sections}`])
  },
)

modTest('at the emergency brake through the command the work it went past is named as well', LIVE, async ($, on) => {
  withMod(on)
  const world = sessionWith(on, { tokens: 350_000 })
  const host = hostWith(on, { files: { [FILE]: NOTES } })
  await pauseWith($, world, { background_tasks: [SERVER, BUILD] })
  await startTurn($, 't2')
  await endTurn($, 'answer', { answer: `HANDOFF_PATH: ${FILE}`, turnId: 't2' })
  await world.clock.settle()
  const sections = `${STANDING}\n- npm run dev (task b1)\n\n${FORCED}\n- npm run build (task b2)`
  expect(host.steps).toEqual([RUN, 'run clear', `submit ${firstMessage(NOTES)}\n\n${sections}`])
})

modTest('at the emergency brake for a timer alone no work is named', methods('internal-handoff', 'none'), async ($, on) => {
  withMod(on)
  const world = sessionWith(on, { tokens: 350_000 })
  const host = hostWith(on, { modelFork: ANSWERED })
  await pauseWith($, world, { background_tasks: [SERVER], session_crons: [{ recurring: false }] })
  expect(host.steps).toEqual(['run clear', `submit ${firstMessage(ANSWERED.text)}\n\n${STANDING}\n- npm run dev (task b1)`])
})
