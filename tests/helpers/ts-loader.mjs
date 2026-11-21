import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import Module, { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
export const PROJECT_ROOT = path.resolve(__dirname, '../..')

const baseRequire = createRequire(path.join(PROJECT_ROOT, 'package.json'))
const ts = baseRequire('typescript')

function resolveFilePath(basePath) {
  const candidates = [
    basePath,
    `${basePath}.ts`,
    `${basePath}.tsx`,
    `${basePath}.js`,
    `${basePath}.jsx`,
    `${basePath}.mjs`,
    path.join(basePath, 'index.ts'),
    path.join(basePath, 'index.tsx'),
    path.join(basePath, 'index.js'),
  ]
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return path.normalize(candidate)
    }
  }
  return null
}

/**
 * Loader biên dịch trực tiếp mã nguồn .ts/.tsx của HANDY-web trong bộ nhớ,
 * cho phép inject mock tại ranh giới ngoài (Supabase, Next navigation/link, React test harness).
 */
export function createProjectLoader(mockModules = {}) {
  const cache = new Map()
  const normalizedMocks = new Map()

  for (const [key, value] of Object.entries(mockModules)) {
    normalizedMocks.set(key, value)
    if (key.startsWith('@/')) {
      const resolved = resolveFilePath(path.resolve(PROJECT_ROOT, key.slice(2)))
      if (resolved) normalizedMocks.set(resolved, value)
    }
  }

  function loadModule(specifier, fromDir = PROJECT_ROOT) {
    if (normalizedMocks.has(specifier)) {
      return normalizedMocks.get(specifier)
    }

    let targetPath = null
    if (specifier.startsWith('@/')) {
      targetPath = resolveFilePath(path.resolve(PROJECT_ROOT, specifier.slice(2)))
    } else if (specifier.startsWith('./') || specifier.startsWith('../')) {
      targetPath = resolveFilePath(path.resolve(fromDir, specifier))
    }

    if (!targetPath) {
      return baseRequire(specifier)
    }

    if (normalizedMocks.has(targetPath)) {
      return normalizedMocks.get(targetPath)
    }

    if (cache.has(targetPath)) {
      return cache.get(targetPath).exports
    }

    const source = fs.readFileSync(targetPath, 'utf8')
    const { outputText } = ts.transpileModule(source, {
      fileName: targetPath,
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: true,
        allowJs: true,
        moduleResolution: ts.ModuleResolutionKind.Node10,
      },
    })

    const mod = new Module(targetPath)
    mod.filename = targetPath
    cache.set(targetPath, mod)

    const localRequire = (childSpecifier) => loadModule(childSpecifier, path.dirname(targetPath))
    localRequire.resolve = baseRequire.resolve

    const wrapped = `(function(exports, require, module, __filename, __dirname) {\n${outputText}\n})`
    const compiledFn = vm.runInThisContext(wrapped, { filename: targetPath })
    compiledFn(mod.exports, localRequire, mod, targetPath, path.dirname(targetPath))
    mod.loaded = true
    return mod.exports
  }

  return {
    load(specifier) {
      return loadModule(specifier, PROJECT_ROOT)
    },
    clearCache() {
      cache.clear()
    },
  }
}
