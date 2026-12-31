import whyIsNodeRunning, { getActiveResources } from 'why-is-node-running'
import { strict as assert } from 'node:assert'
import { AsyncResource } from 'node:async_hooks'
import { test } from 'node:test'
import { setImmediate } from 'node:timers/promises'

test('snapshots are detached and keep tracking new and destroyed handles', async () => {
  const first = new AsyncResource('SnapshotTest')
  const id = first.asyncId()
  const find = () => getActiveResources().find(handle => handle.asyncId === id)
  const entry = find()
  assert.equal(entry.type, 'SnapshotTest')
  assert.ok(entry.stacks.some(frame => frame.fileName === import.meta.url))
  assert.ok(entry.stacks.every(frame => !frame.fileName.startsWith('node:')))
  assert.deepEqual(JSON.parse(JSON.stringify(entry)), entry)
  assert.equal('resourceRef' in entry, false)

  entry.stacks[0].fileName = 'changed'
  entry.stacks.length = 0
  assert.notEqual(find().stacks[0].fileName, 'changed')

  const second = new AsyncResource('SnapshotTest')
  first.emitDestroy()
  await setImmediate()
  assert.equal(find(), undefined)
  assert.ok(getActiveResources().some(handle => handle.asyncId === second.asyncId()))
  second.emitDestroy()
})

test('snapshots follow ref and unref on a real timer', () => {
  const timer = setInterval(() => {}, 60000)
  try {
    const timers = () => getActiveResources().filter(handle => handle.type === 'Timeout')
    const referenced = timers()
    timer.unref()
    const unreferenced = timers()
    assert.equal(unreferenced.length, referenced.length - 1)
    timer.ref()
    assert.deepEqual(timers(), referenced)
  } finally {
    clearInterval(timer)
  }
})

test('a resource without a captured stack is still reported', () => {
  const limit = Error.stackTraceLimit
  let handle
  try {
    Error.stackTraceLimit = 0
    handle = new AsyncResource('NoStackTest')
  } finally {
    Error.stackTraceLimit = limit
  }
  const entry = getActiveResources().find(entry => entry.asyncId === handle.asyncId())
  assert.deepEqual(entry.stacks, [])
  handle.emitDestroy()
})

test('the default reporter still prints the same handles and locations', () => {
  const handle = new AsyncResource('ReportTest')
  const snapshot = getActiveResources()
  const frame = snapshot.find(entry => entry.asyncId === handle.asyncId()).stacks[0]
  const lines = []
  whyIsNodeRunning({ error: line => lines.push(line) })
  assert.equal(lines[0], `There are ${snapshot.length} handle(s) keeping the process running.`)
  assert.deepEqual(lines.filter(line => line.startsWith('# ')), snapshot.map(entry => `# ${entry.type}`))
  const location = lines[lines.indexOf('# ReportTest') + 1]
  assert.ok(location.includes(`test.js:${frame.lineNumber}`))
  handle.emitDestroy()
})
