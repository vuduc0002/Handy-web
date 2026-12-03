import { createProjectLoader } from './ts-loader.mjs'

const FRAGMENT = Symbol.for('react.fragment')

function normalizeChildren(children) {
  if (children === null || children === undefined || typeof children === 'boolean') {
    return []
  }
  if (Array.isArray(children)) {
    return children.flatMap(normalizeChildren)
  }
  return [children]
}

export function extractText(node) {
  if (node === null || node === undefined || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(extractText).join(' ')
  if (typeof node === 'object') {
    return normalizeChildren(node.children).map(extractText).join(' ').replace(/\s+/g, ' ').trim()
  }
  return ''
}

export function findAll(node, predicate, acc = []) {
  if (!node || typeof node !== 'object') return acc
  if (Array.isArray(node)) {
    for (const item of node) findAll(item, predicate, acc)
    return acc
  }
  if (predicate(node)) acc.push(node)
  for (const child of normalizeChildren(node.children)) {
    findAll(child, predicate, acc)
  }
  return acc
}

function depsChanged(prevDeps, nextDeps) {
  if (!prevDeps || !nextDeps) return true
  if (prevDeps.length !== nextDeps.length) return true
  for (let i = 0; i < nextDeps.length; i++) {
    if (!Object.is(prevDeps[i], nextDeps[i])) return true
  }
  return false
}

/**
 * Môi trường giả lập React Functional Component (hỗ trợ hooks, derived setState trong render,
 * child stateful components, Suspense, framer-motion & async flush) để test UI component trong Node.
 */
export function createComponentHarness(extraMocks = {}) {
  let activeInstance = null

  function nextHook() {
    if (!activeInstance) {
      throw new Error('Hooks can only be called inside a rendered component')
    }
    const idx = activeInstance.hookIndex++
    if (!activeInstance.hooks[idx]) {
      activeInstance.hooks[idx] = { initialized: false }
    }
    return activeInstance.hooks[idx]
  }

  function scheduleRender(inst) {
    const root = inst.root || inst
    if (root.unmounted) return
    if (inst.isRendering) {
      inst.didSetStateDuringRender = true
      return
    }
    if (!root.renderQueued) {
      root.renderQueued = true
      queueMicrotask(() => {
        root.renderQueued = false
        if (!root.unmounted) {
          renderComponentInstance(root, root, 'root')
        }
      })
    }
  }

  function expandWithChildComponents(node, rootInst, keyPath) {
    if (node === null || node === undefined || typeof node === 'boolean') return null
    if (typeof node === 'string' || typeof node === 'number') return node
    if (Array.isArray(node)) {
      return node.map((c, idx) => expandWithChildComponents(c, rootInst, `${keyPath}.${idx}`))
    }
    if (typeof node.type === 'symbol') {
      return {
        type: 'Fragment',
        props: {},
        children: normalizeChildren(
          expandWithChildComponents(node.props?.children, rootInst, `${keyPath}.frag`)
        ),
      }
    }
    if (typeof node.type === 'function') {
      const compName = node.type.name || 'Anonymous'
      const childKey = `${keyPath}:${compName}`
      let childInst = rootInst.childInstances.get(childKey)
      if (!childInst || childInst.Component !== node.type) {
        childInst = {
          Component: node.type,
          props: node.props || {},
          root: rootInst,
          hooks: [],
          hookIndex: 0,
          isRendering: false,
          didSetStateDuringRender: false,
          stagedEffects: [],
          tree: null,
        }
        rootInst.childInstances.set(childKey, childInst)
      } else {
        childInst.props = node.props || {}
      }
      return renderComponentInstance(childInst, rootInst, childKey)
    }

    const props = { ...(node.props || {}) }
    const rawChildren = props.children
    delete props.children
    return {
      type: node.type,
      props,
      children: normalizeChildren(
        expandWithChildComponents(rawChildren, rootInst, `${keyPath}.${String(node.type)}`)
      ),
    }
  }

  function renderComponentInstance(inst, rootInst, keyPath) {
    const prevInstance = activeInstance
    activeInstance = inst
    let rawTree = null
    let effectsToRun = []

    try {
      for (let pass = 0; pass < 25; pass++) {
        inst.hookIndex = 0
        inst.isRendering = true
        inst.didSetStateDuringRender = false
        inst.stagedEffects = []
        rawTree = inst.Component(inst.props)
        inst.isRendering = false
        if (!inst.didSetStateDuringRender) {
          effectsToRun = inst.stagedEffects
          break
        }
      }
    } finally {
      activeInstance = prevInstance
    }

    for (const item of effectsToRun) {
      item.hook.deps = item.nextDeps
    }

    const expandedTree = expandWithChildComponents(rawTree, rootInst, keyPath)
    inst.tree = expandedTree

    for (const item of effectsToRun) {
      if (typeof item.hook.cleanup === 'function') {
        try {
          item.hook.cleanup()
        } catch {
          // ignore cleanup error in test
        }
        item.hook.cleanup = undefined
      }
      const cleanup = item.fn()
      if (typeof cleanup === 'function') {
        item.hook.cleanup = cleanup
      }
    }
    return expandedTree
  }

  const reactMock = {
    Fragment: FRAGMENT,
    Suspense: function Suspense({ children }) {
      return children ?? null
    },
    createElement(type, props, ...children) {
      const mergedProps = { ...(props || {}) }
      if (children.length === 1) mergedProps.children = children[0]
      else if (children.length > 1) mergedProps.children = children
      return { type, props: mergedProps }
    },
    useState(initial) {
      const hook = nextHook()
      const inst = activeInstance
      if (!hook.initialized) {
        hook.initialized = true
        hook.value = typeof initial === 'function' ? initial() : initial
      }
      const setState = (updater) => {
        const nextVal = typeof updater === 'function' ? updater(hook.value) : updater
        if (!Object.is(hook.value, nextVal)) {
          hook.value = nextVal
          scheduleRender(inst)
        }
      }
      return [hook.value, setState]
    },
    useRef(initial) {
      const hook = nextHook()
      if (!hook.initialized) {
        hook.initialized = true
        hook.ref = { current: initial }
      }
      return hook.ref
    },
    useMemo(factory, deps) {
      const hook = nextHook()
      if (!hook.initialized || depsChanged(hook.deps, deps)) {
        hook.initialized = true
        hook.deps = deps
        hook.value = factory()
      }
      return hook.value
    },
    useCallback(fn, deps) {
      return reactMock.useMemo(() => fn, deps)
    },
    useEffect(fn, deps) {
      const hook = nextHook()
      const inst = activeInstance
      const isFirstEffect = !hook.effectCommitted
      if (isFirstEffect || depsChanged(hook.deps, deps)) {
        hook.effectCommitted = true
        inst.stagedEffects.push({ hook, fn, nextDeps: deps })
      }
    },
    useLayoutEffect(fn, deps) {
      return reactMock.useEffect(fn, deps)
    },
    useSyncExternalStore(_sub, getSnapshot) {
      return getSnapshot()
    },
    use(value) {
      return value
    },
  }
  reactMock.default = reactMock

  const jsxRuntimeMock = {
    Fragment: FRAGMENT,
    jsx(type, props) {
      return { type, props: props || {} }
    },
    jsxs(type, props) {
      return { type, props: props || {} }
    },
    jsxDEV(type, props) {
      return { type, props: props || {} }
    },
  }

  const lucideProxy = new Proxy(
    {},
    {
      get(_target, iconName) {
        if (iconName === '__esModule') return true
        return function MockIcon(props = {}) {
          return {
            type: 'svg',
            props: { 'data-icon': String(iconName), ...props },
          }
        }
      },
    }
  )

  const linkMock = {
    __esModule: true,
    default: function MockLink({ href, children, ...rest }) {
      return { type: 'a', props: { href, ...rest, children } }
    },
  }

  const imageMock = {
    __esModule: true,
    default: function MockImage({ src, alt, ...rest }) {
      return { type: 'img', props: { src, alt, ...rest } }
    },
  }

  const dynamicMock = {
    __esModule: true,
    default: function mockDynamic() {
      return function DynamicStub() {
        return null
      }
    },
  }

  const rechartsMock = new Proxy(
    {},
    {
      get(_t, name) {
        if (name === '__esModule') return true
        return function RechartsStub({ children }) {
          return { type: `recharts-${String(name)}`, props: { children } }
        }
      },
    }
  )

  const motionProxy = new Proxy(
    {},
    {
      get(_t, tag) {
        return function MotionTag({ children, ...rest }) {
          return { type: String(tag), props: { ...rest, children } }
        }
      },
    }
  )

  const framerMotionMock = {
    __esModule: true,
    motion: motionProxy,
    AnimatePresence: function AnimatePresence({ children }) {
      return children ?? null
    },
  }

  const loader = createProjectLoader({
    react: reactMock,
    'react/jsx-runtime': jsxRuntimeMock,
    'react/jsx-dev-runtime': jsxRuntimeMock,
    'lucide-react': lucideProxy,
    'next/link': linkMock,
    'next/image': imageMock,
    'next/dynamic': dynamicMock,
    recharts: rechartsMock,
    'framer-motion': framerMotionMock,
    ...extraMocks,
  })

  async function flush(ms = 25) {
    await new Promise((r) => setTimeout(r, ms))
    await Promise.resolve()
  }

  function mount(Component, initialProps = {}) {
    const inst = {
      Component,
      props: initialProps,
      root: null,
      childInstances: new Map(),
      hooks: [],
      hookIndex: 0,
      isRendering: false,
      didSetStateDuringRender: false,
      renderQueued: false,
      stagedEffects: [],
      tree: null,
      unmounted: false,
    }
    inst.root = inst
    renderComponentInstance(inst, inst, 'root')

    return {
      get tree() {
        return inst.tree
      },
      text() {
        return extractText(inst.tree)
      },
      findAll(predicate) {
        return findAll(inst.tree, predicate)
      },
      findByText(substr, tagType) {
        return findAll(
          inst.tree,
          (n) =>
            (!tagType || n.type === tagType) &&
            extractText(n).includes(substr)
        )
      },
      rerender(nextProps) {
        inst.props = nextProps
        return renderComponentInstance(inst, inst, 'root')
      },
      async flush(ms = 25) {
        await flush(ms)
      },
      unmount() {
        inst.unmounted = true
        for (const h of inst.hooks) {
          if (typeof h.cleanup === 'function') {
            h.cleanup()
            h.cleanup = undefined
          }
        }
        for (const child of inst.childInstances.values()) {
          for (const h of child.hooks) {
            if (typeof h.cleanup === 'function') {
              h.cleanup()
              h.cleanup = undefined
            }
          }
        }
      },
    }
  }

  return { loader, mount, flush }
}

/**
 * Giả lập tối thiểu browser globals cho component client chạy trong Node.
 */
export function setupBrowserGlobals() {
  const prevWindow = globalThis.window
  const prevDocument = globalThis.document
  const prevLocalStorage = globalThis.localStorage
  const prevAlert = globalThis.alert

  const windowListeners = new Map()
  const documentListeners = new Map()
  const storageMap = new Map()
  const alerts = []
  const confirmQueue = []

  const localStorageMock = {
    getItem(k) {
      return storageMap.has(k) ? storageMap.get(k) : null
    },
    setItem(k, v) {
      storageMap.set(k, String(v))
    },
    removeItem(k) {
      storageMap.delete(k)
    },
    clear() {
      storageMap.clear()
    },
  }

  const documentMock = {
    visibilityState: 'visible',
    body: { style: { overflow: '' } },
    addEventListener(type, cb) {
      if (!documentListeners.has(type)) documentListeners.set(type, new Set())
      documentListeners.get(type).add(cb)
    },
    removeEventListener(type, cb) {
      documentListeners.get(type)?.delete(cb)
    },
    dispatchEvent(evt) {
      for (const cb of documentListeners.get(evt.type) || []) cb(evt)
    },
  }

  const windowMock = {
    scrollY: 0,
    confirm() {
      if (confirmQueue.length > 0) return confirmQueue.shift()
      return true
    },
    speechSynthesis: { cancel() {}, speak() {} },
    addEventListener(type, cb) {
      if (!windowListeners.has(type)) windowListeners.set(type, new Set())
      windowListeners.get(type).add(cb)
    },
    removeEventListener(type, cb) {
      windowListeners.get(type)?.delete(cb)
    },
    dispatchEvent(evt) {
      for (const cb of windowListeners.get(evt.type) || []) cb(evt)
    },
    print() {},
  }

  globalThis.window = windowMock
  globalThis.document = documentMock
  globalThis.localStorage = localStorageMock
  globalThis.alert = (msg) => {
    alerts.push(String(msg))
  }

  return {
    alerts,
    confirmQueue,
    storageMap,
    documentListeners,
    windowListeners,
    triggerVisibilityChange(state = 'visible') {
      documentMock.visibilityState = state
      documentMock.dispatchEvent({ type: 'visibilitychange' })
    },
    restore() {
      globalThis.window = prevWindow
      globalThis.document = prevDocument
      globalThis.localStorage = prevLocalStorage
      globalThis.alert = prevAlert
    },
  }
}
