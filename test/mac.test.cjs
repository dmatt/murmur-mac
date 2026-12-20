'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { createMac } = require('../src/mac.cjs')

// Use the same bridge on non-Macs with a counter for copied native references.
function setup() {
  const attrs = {
    AXFocusedApplication: 'app', AXFocusedUIElement: 'field', AXRole: 'AXTextField',
    AXWindow: 'win', AXEnabled: true, AXSelectedTextRange: [2, 0]
  }
  const state = {
    attrs, pid: process.pid + 1, secure: false, flags: 0, direct: true,
    writable: true, canPost: true, writes: [], events: [], outstanding: 0
  }
  function keep(value) { state.outstanding++; return { value } }
  const native = {
    IsSecureEventInputEnabled: () => state.secure,
    CFStringCreateWithCString: (_, name) => keep(name),
    CFEqual: (a, b) => a.value === b.value,
    CFRetain: ({ value }) => keep(value),
    CFRelease: () => state.outstanding--,
    CFGetTypeID: ({ value }) => Array.isArray(value) ? 3 : typeof value === 'boolean' ? 2 : 1,
    CFBooleanGetTypeID: () => 2,
    CFBooleanGetValue: ({ value }) => value,
    AXUIElementGetTypeID: () => 1,
    AXValueGetTypeID: () => 3,
    AXValueGetValue({ value: range }, type, buffer) {
      range.forEach((n, i) => buffer.writeBigInt64LE(BigInt(n), i * 8))
      return type === 4
    },
    AXUIElementCreateSystemWide: () => keep('system'),
    AXUIElementSetMessagingTimeout: () => 0,
    AXUIElementGetPid(_, pid) { pid[0] = state.pid; return 0 },
    AXUIElementCopyAttributeValue(_, { value: name }, out) {
      if (state.error === name) return -25204
      if (!(name in attrs)) return -25205
      out[0] = keep(attrs[name])
      if (state.switchAfter === name) attrs.AXFocusedUIElement = 'other'
      return 0
    },
    AXUIElementIsAttributeSettable(_, { value: name }, out) {
      out[0] = state.writable && (state.direct || name === 'AXValue')
      return 0
    },
    AXUIElementSetAttributeValue(...refs) {
      state.writes.push(refs.map(ref => ref.value))
      return state.writeError || 0
    },
    CGPreflightPostEventAccess: () => state.canPost,
    CGEventSourceFlagsState: () => state.flags,
    CGEventCreateKeyboardEvent: (_, code, down) => keep({ code, down }),
    CGEventSetFlags: ({ value }, flags) => { value.flags = flags },
    CGEventKeyboardSetUnicodeString({ value }, size, bytes) {
      value.text = bytes.toString('utf16le', 0, size * 2)
    },
    CGEventPostToPid: (pid, { value }) => state.events.push({ pid, ...value })
  }
  const load = () => ({ func: proto => native[proto.match(/(\w+)\(/)[1]] })
  return Object.assign(state, createMac(load))
}

test('AX edits only the current selection and releases copied references', () => {
  const m = setup()
  const token = m.capture()
  assert.equal(m.same(token), true)
  assert.equal(m.insert(token, 'Hello 👋'), true)
  assert.deepEqual(m.writes, [['field', 'AXSelectedText', 'Hello 👋']])
  m.release(token)
  m.release(token)
  assert.equal(m.insert(token, 'late'), false)
  assert.equal(m.outstanding, 0)
})

test('changes in editor, selection, permission or security prevent insertion', () => {
  for (const change of [
    { pid: process.pid }, { pid: process.pid + 2 }, { secure: true }, { writable: false },
    { flags: 0x100000 }, { error: 'AXSubrole' }, { switchAfter: 'AXSelectedTextRange' },
    { attrs: { AXEnabled: false } }, { attrs: { AXRole: 'AXButton' } },
    { attrs: { AXSubrole: 'AXSecureTextField' } }, { attrs: { AXWindow: 'win2' } },
    { attrs: { AXFocusedUIElement: 'field2' } }, { attrs: { AXSelectedTextRange: [2, 1] } }
  ]) {
    const m = setup()
    const token = m.capture()
    if (change.attrs) Object.assign(m.attrs, change.attrs)
    else Object.assign(m, change)
    assert.equal(m.insert(token, 'secret'), false, JSON.stringify(change))
    assert.deepEqual([...m.writes, ...m.events], [])
    m.release(token)
    assert.equal(m.outstanding, 0)
  }
})

test('Unicode fallback targets only the app and keeps surrogate pairs intact', () => {
  const m = setup()
  m.direct = false
  delete m.attrs.AXSelectedTextRange
  const token = m.capture()
  for (const text of ['\t', 'a\nb', 'a\rb', '\u0000', 'a\u2028b', '']) assert.equal(m.insert(token, text), false)
  m.canPost = false
  assert.equal(m.insert(token, 'skip'), false)
  m.canPost = true
  const text = '1'.repeat(19) + '🎈 second chunk'
  assert.equal(m.insert(token, text), true)
  assert.deepEqual(m.events.map(e => e.down), [true, false, true, false])
  assert.equal(m.events.filter(e => e.down).map(e => e.text).join(''), text)
  assert.ok(m.events.every(e => e.text.isWellFormed() && e.pid === m.pid && e.flags === 0))
  m.release(token)
  assert.equal(m.outstanding, 0)
})

test('a failed AX write is never retried as synthetic typing', () => {
  const m = setup()
  m.writeError = -25204
  const token = m.capture()
  assert.equal(m.insert(token, 'possibly committed'), false)
  assert.equal(m.events.length, 0)
  m.release(token)
  assert.equal(m.outstanding, 0)
})
