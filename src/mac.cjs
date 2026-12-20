'use strict'

// Main process only. The public token is opaque. Native pointers never cross IPC.
function createMac(load = require('koffi').load) {
  const framework = name => load('/System/Library/Frameworks/' + name + '.framework/' + name)
  const ax = framework('ApplicationServices')
  const cf = framework('CoreFoundation')
  const cg = framework('CoreGraphics')
  const secureInput = framework('Carbon').func('uint8_t IsSecureEventInputEnabled(void)')

  const createString = cf.func('void *CFStringCreateWithCString(void *, const char *, uint32_t)')
  const equal = cf.func('uint8_t CFEqual(void *, void *)')
  const retain = cf.func('void *CFRetain(void *)')
  const drop = cf.func('void CFRelease(void *)')
  const type = cf.func('unsigned long CFGetTypeID(void *)')
  const booleanType = cf.func('unsigned long CFBooleanGetTypeID(void)')()
  const boolValue = cf.func('uint8_t CFBooleanGetValue(void *)')
  const elementType = ax.func('unsigned long AXUIElementGetTypeID(void)')()
  const valueType = ax.func('unsigned long AXValueGetTypeID(void)')()
  const unpack = ax.func('uint8_t AXValueGetValue(void *, uint32_t, void *)')
  const system = ax.func('void *AXUIElementCreateSystemWide(void)')
  const timeout = ax.func('int AXUIElementSetMessagingTimeout(void *, float)')
  const getPid = ax.func('int AXUIElementGetPid(void *, _Out_ int *)')
  const copy = ax.func('int AXUIElementCopyAttributeValue(void *, void *, _Out_ void **)')
  const writable = ax.func('int AXUIElementIsAttributeSettable(void *, void *, _Out_ uint8_t *)')
  const set = ax.func('int AXUIElementSetAttributeValue(void *, void *, void *)')

  const canPost = cg.func('bool CGPreflightPostEventAccess(void)')
  const flags = cg.func('uint64_t CGEventSourceFlagsState(int)')
  const key = cg.func('void *CGEventCreateKeyboardEvent(void *, uint16_t, bool)')
  const clearFlags = cg.func('void CGEventSetFlags(void *, uint64_t)')
  const unicode = cg.func('void CGEventKeyboardSetUnicodeString(void *, unsigned long, const uint16_t *)')
  const post = cg.func('void CGEventPostToPid(int, void *)')

  const tokens = new WeakMap()
  const missing = new Set([-25205, -25208, -25212]) // unsupported, unimplemented, unset
  const utf8 = 0x08000100

  function inspect(action, activate = false) {
    const owned = []
    function own(ref) {
      if (!ref) throw new Error('Missing native value')
      owned.push(ref)
      return ref
    }
    const string = text => own(createString(null, text, utf8))
    function get(element, name, optional = false) {
      const out = [null]
      const error = copy(element, string(name), out)
      if (optional && missing.has(error)) return null
      if (error) throw new Error('Accessibility query failed')
      return own(out[0])
    }
    function isWritable(element, name) {
      const out = [0]
      const error = writable(element, string(name), out)
      if (missing.has(error)) return false
      if (error) throw new Error('Accessibility write check failed')
      return !!out[0]
    }
    try {
      if (secureInput()) return null
      const root = own(system())
      timeout(root, 0.15)
      const app = get(root, 'AXFocusedApplication')
      const pid = [0]
      if (type(app) !== elementType || getPid(app, pid) || pid[0] <= 0 || pid[0] === process.pid) return null

      // Asking for the app role activates the accessibility tree in Chrome.
      // Electron apps also expose a manual activation attribute for assistive apps.
      if (activate) {
        try {
          get(app, 'AXRole', true)
          const manual = get(app, 'AXManualAccessibility', true)
          if (manual && type(manual) === booleanType && !boolValue(manual)) {
            const enabled = require('koffi').decode(cf.symbol('kCFBooleanTrue'), 'void *')
            if (enabled) set(app, string('AXManualAccessibility'), enabled)
          }
        } catch {} // Optional. Still require a real editable field below.
      }
      const field = get(app, 'AXFocusedUIElement')
      if (type(field) !== elementType) return null
      const role = get(field, 'AXRole')
      if (!['AXTextField', 'AXTextArea', 'AXComboBox'].some(r => equal(role, string(r)))) return null
      const subrole = get(field, 'AXSubrole', true)
      if (subrole && equal(subrole, string('AXSecureTextField'))) return null
      const enabled = get(field, 'AXEnabled', true)
      if (enabled && (type(enabled) !== booleanType || !boolValue(enabled))) return null
      const direct = isWritable(field, 'AXSelectedText')
      if (!direct && !isWritable(field, 'AXValue')) return null
      const window = get(field, 'AXWindow', true) || get(app, 'AXFocusedWindow')
      if (type(window) !== elementType) return null

      // Only ask for the selection offsets, never the text or clipboard.
      const selection = get(field, 'AXSelectedTextRange', true)
      let range = null
      if (selection) {
        range = Buffer.alloc(16) // CFRange on arm64 has two signed 64-bit indices.
        if (type(selection) !== valueType || !unpack(selection, 4, range) ||
            range.readBigUInt64LE(0) > Number.MAX_SAFE_INTEGER ||
            range.readBigUInt64LE(8) > Number.MAX_SAFE_INTEGER) return null
      }
      return action({ pid: pid[0], window, field, range, direct }, { own, string, root, app, get })
    } catch {
      // AX calls can fail if the other process exits or becomes unresponsive.
      return null
    } finally {
      for (const ref of owned.reverse()) drop(ref)
    }
  }

  function capture() {
    return inspect(({ pid, window, field, range }) => {
      const token = Object.freeze({})
      tokens.set(token, { pid, window: retain(window), field: retain(field), range })
      return token
    }, true)
  }

  function release(token) {
    const previous = tokens.get(token)
    if (!previous) return
    tokens.delete(token)
    drop(previous.field)
    drop(previous.window)
  }

  function matches(previous, current) {
    return previous.pid === current.pid &&
      equal(previous.window, current.window) && equal(previous.field, current.field) &&
      (previous.range ? current.range && previous.range.equals(current.range) : !current.range)
  }

  function same(token) {
    const previous = tokens.get(token)
    return !!previous && !!inspect(current => matches(previous, current))
  }

  function insert(token, text) {
    const previous = tokens.get(token)
    if (!previous || typeof text !== 'string' || !text.trim() || text.length > 4096 || !text.isWellFormed() ||
        /[\x00-\x1f\x7f-\x9f\u2028\u2029]/u.test(text)) return false
    return !!inspect((current, { own, string, root, app, get }) => {
      if (!matches(previous, current)) return false
      const events = []
      if (!current.direct) {
        // A few editors expose only AXValue for editing. Never overwrite a
        // whole field. Send Unicode events just to its owning app instead.
        if (!canPost()) return false
        for (let start = 0; start < text.length;) {
          let end = Math.min(start + 20, text.length)
          if (end < text.length && /[\uDC00-\uDFFF]/.test(text[end])) end--
          const bytes = Buffer.from(text.slice(start, end), 'utf16le')
          for (const down of [true, false]) {
            const event = own(key(null, 0, down))
            clearFlags(event, 0)
            unicode(event, bytes.length / 2, bytes)
            events.push(event)
          }
          start = end
        }
      }
      // Check focus again immediately before writing. Avoid turning a held
      // Shift, Control, Option or Command key into a shortcut.
      if (!equal(get(root, 'AXFocusedApplication'), app) ||
          !equal(get(app, 'AXFocusedUIElement'), current.field) ||
          secureInput() || (Number(flags(0)) & 0x1e0000)) return false
      if (current.direct) {
        // A timeout may mean the edit succeeded. Never retry via events.
        return set(current.field, string('AXSelectedText'), string(text)) === 0
      }
      for (const event of events) post(current.pid, event)
      return true // Posted, receipt cannot be confirmed on this path.
    })
  }

  return { capture, same, insert, release }
}

module.exports = { createMac }
