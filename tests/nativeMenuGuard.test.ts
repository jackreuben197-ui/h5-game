import assert from 'node:assert/strict'
import test from 'node:test'
import { setupNativeMenuGuard } from '../src/utils/nativeMenuGuard.ts'

test('native menu guard blocks blank surfaces and text selection while preserving editing and sharing', () => {
  const previous = new Map(['document', 'Element', 'Node'].map(key => [
    key, Object.getOwnPropertyDescriptor(globalThis, key),
  ]))
  const listeners = new Map<string, EventListener>()
  const removed: string[] = []
  class TestNode { parentElement: TestElement | null = null }
  class TestElement extends TestNode {
    readonly allowedSelector: string
    constructor(allowedSelector = '') { super(); this.allowedSelector = allowedSelector }
    closest(selector: string): TestElement | null {
      return this.allowedSelector && selector.split(', ').includes(this.allowedSelector)
        ? this : this.parentElement?.closest(selector) ?? null
    }
  }
  Object.defineProperties(globalThis, {
    Node: { configurable: true, value: TestNode },
    Element: { configurable: true, value: TestElement },
    document: { configurable: true, value: {
      addEventListener(type: string, listener: EventListener, options: AddEventListenerOptions) {
        assert.equal(options.capture, true)
        assert.equal(options.passive, false)
        listeners.set(type, listener)
      },
      removeEventListener(type: string, listener: EventListener, options: EventListenerOptions) {
        assert.equal(options.capture, true)
        assert.equal(listeners.get(type), listener)
        removed.push(type)
      },
    } },
  })
  try {
    const stop = setupNativeMenuGuard()
    assert.deepEqual([...listeners.keys()], ['contextmenu', 'selectstart'])
    const dispatch = (target: TestNode | null, type: string): boolean => {
      const event = new Event(type, { cancelable: true })
      Object.defineProperty(event, 'target', { value: target })
      listeners.get(type)!(event)
      return event.defaultPrevented
    }
    for (const type of listeners.keys()) {
      // Covers html/body/full-screen table elements, text nodes and document.
      for (const target of [new TestElement(), new TestNode(), null]) {
        assert.equal(dispatch(target, type), true)
      }
      for (const selector of ['input', 'textarea', '[contenteditable="true"]',
        '[contenteditable=""]', '[contenteditable="plaintext-only"]', '[data-allow-native-menu="true"]']) {
        const editable = new TestElement(selector)
        const child = new TestNode(); child.parentElement = editable
        assert.equal(dispatch(editable, type), false, selector)
        assert.equal(dispatch(child, type), false, `${selector} text child`)
      }
    }
    stop()
    assert.deepEqual(removed, ['contextmenu', 'selectstart'])
  } finally {
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
  }
})

test('native menu guard is safe without a browser document', () => {
  assert.doesNotThrow(() => setupNativeMenuGuard()())
})
