import { randomUUID } from 'node:crypto'

function clone(value) {
  return value === undefined ? undefined : structuredClone(value)
}

function projectColumns(table, row, selectClause, db) {
  const out = clone(row)
  if (!selectClause || selectClause.trim() === '*') {
    return out
  }

  const parts = []
  let depth = 0
  let current = ''
  for (const ch of selectClause) {
    if (ch === '(') depth += 1
    if (ch === ')') depth -= 1
    if (ch === ',' && depth === 0) {
      parts.push(current.trim())
      current = ''
    } else {
      current += ch
    }
  }
  if (current.trim()) parts.push(current.trim())

  const projected = {}
  for (const part of parts) {
    const joinMatch = part.match(/^([a-zA-Z0-9_]+)(?:![a-zA-Z0-9_]+)?\(([^)]+)\)$/)
    if (joinMatch) {
      const [, relTable, relCols] = joinMatch
      if (table === 'vocabularies' && relTable === 'topics') {
        const topicRow = db.topics.find((t) => t.id === row.topic_id) || null
        projected.topics = topicRow ? projectColumns('topics', topicRow, relCols, db) : null
      }
    } else if (part in out) {
      projected[part] = out[part]
    }
  }
  return projected
}

/**
 * Bộ giả lập Supabase (Admin + Client + Storage) trong bộ nhớ phục vụ kiểm thử đơn vị & concurrency.
 */
export function createFakeSupabase(seed = {}) {
  const state = {
    authUsers: clone(seed.authUsers || []),
    profiles: clone(seed.profiles || []),
    transactions: clone(seed.transactions || []),
    support_requests: clone(seed.support_requests || []),
    vocabularies: clone(seed.vocabularies || []),
    topics: clone(seed.topics || []).map((t) => ({ is_deleted: false, ...t })),
    buckets: new Map(
      (seed.buckets || [{ name: 'handy-images', public: true }]).map((b) => [b.name, clone(b)])
    ),
    storageObjects: new Map(),
    currentUser: clone(seed.currentUser || null),
    currentSessionToken: seed.currentSessionToken || null,
    authListeners: new Set(),
    queryLogs: [],
    storageLogs: [],
    networkErrorOnGetUser: null,
    hooks: {
      onBeforeTxInsert: null,
      failExistingTxSelect: false,
      failProfilesUpdate: false,
      failVocabUpdate: false,
      failTopicsMissingIsDeleted: false,
      failGetUserOnce: null,
    },
  }

  function emitAuthChange(event, user, token) {
    state.currentUser = clone(user)
    state.currentSessionToken = token || null
    const session = user ? { user: clone(user), access_token: token || 'mock-jwt' } : null
    for (const cb of state.authListeners) {
      cb(event, session)
    }
  }

  function makeQueryBuilder(table, roleContext) {
    const op = {
      type: 'select',
      selectClause: '*',
      payload: null,
      upsertOptions: null,
      filters: [],
      orderBy: null,
      limitCount: null,
      expectSingle: false,
      expectMaybeSingle: false,
      hasReturnSelect: false,
    }

    async function execute() {
      const tableRows = state[table]
      if (!tableRows) {
        return { data: null, error: { message: `Unknown table: ${table}` } }
      }

      if (
        table === 'transactions' &&
        op.type === 'select' &&
        state.hooks.failExistingTxSelect &&
        op.filters.some((f) => f.col === 'payment_method')
      ) {
        return { data: null, error: { message: 'Simulated DB error checking idempotency' } }
      }

      state.queryLogs.push({
        roleContext,
        table,
        type: op.type,
        selectClause: op.selectClause,
        filters: clone(op.filters),
      })

      const resolveValue = (row, col) => {
        if (col.includes('.') && table === 'vocabularies') {
          const [relTable, relCol] = col.split('.')
          if (relTable === 'topics') {
            const topicRow = state.topics.find((t) => t.id === row.topic_id)
            return topicRow ? topicRow[relCol] : undefined
          }
        }
        return row[col]
      }

      const matchesFilters = (row) =>
        op.filters.every(({ kind, col, val }) => {
          const fieldVal = resolveValue(row, col)
          if (kind === 'eq') return fieldVal === val
          if (kind === 'neq') return fieldVal !== val
          if (kind === 'ilike') {
            const needle = String(val).replace(/%/g, '').toLowerCase()
            return String(fieldVal ?? '').toLowerCase().includes(needle)
          }
          return true
        })

      if (op.type === 'select') {
        let rows = tableRows.filter(matchesFilters)
        if (op.orderBy) {
          const { col, ascending } = op.orderBy
          rows = [...rows].sort((a, b) => {
            const av = a[col] ?? ''
            const bv = b[col] ?? ''
            return ascending ? String(av).localeCompare(String(bv)) : String(bv).localeCompare(String(av))
          })
        }
        if (typeof op.limitCount === 'number') {
          rows = rows.slice(0, op.limitCount)
        }
        const projected = rows.map((r) => projectColumns(table, r, op.selectClause, state))
        if (op.expectSingle) {
          if (projected.length === 0) {
            return {
              data: null,
              error: { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' },
            }
          }
          return { data: projected[0], error: null }
        }
        if (op.expectMaybeSingle) {
          return { data: projected[0] ?? null, error: null }
        }
        return { data: projected, error: null }
      }

      if (op.type === 'insert') {
        if (table === 'transactions' && typeof state.hooks.onBeforeTxInsert === 'function') {
          await state.hooks.onBeforeTxInsert(op.payload)
        }

        const rowsToInsert = Array.isArray(op.payload) ? op.payload : [op.payload]
        const inserted = []
        for (const item of rowsToInsert) {
          const row = {
            id: item.id || randomUUID(),
            created_at: item.created_at || new Date().toISOString(),
            ...clone(item),
          }

          // Mô phỏng UNIQUE partial index idx_transactions_sepay_ref_unique (002_transactions_idempotency_index.sql)
          if (
            table === 'transactions' &&
            row.status === 'SUCCESS' &&
            typeof row.payment_method === 'string' &&
            row.payment_method.startsWith('VIETQR:') &&
            row.payment_method.length > 'VIETQR:'.length
          ) {
            const clash = tableRows.some(
              (existing) =>
                existing.status === 'SUCCESS' && existing.payment_method === row.payment_method
            )
            if (clash) {
              return {
                data: null,
                error: {
                  code: '23505',
                  message: 'duplicate key value violates unique constraint "idx_transactions_sepay_ref_unique"',
                },
              }
            }
          }

          tableRows.push(row)
          inserted.push(projectColumns(table, row, op.selectClause, state))
        }

        if (op.expectSingle) return { data: inserted[0], error: null }
        return { data: op.hasReturnSelect ? inserted : null, error: null }
      }

      if (op.type === 'upsert') {
        const rowsToUpsert = Array.isArray(op.payload) ? op.payload : [op.payload]
        const conflictCol = op.upsertOptions?.onConflict || 'id'
        const ignoreDupes = Boolean(op.upsertOptions?.ignoreDuplicates)
        const resultRows = []

        for (const item of rowsToUpsert) {
          const idx = tableRows.findIndex((r) => r[conflictCol] === item[conflictCol])
          if (idx >= 0) {
            if (!ignoreDupes) {
              tableRows[idx] = { ...tableRows[idx], ...clone(item) }
            }
            resultRows.push(projectColumns(table, tableRows[idx], op.selectClause, state))
          } else {
            const newRow = {
              id: item.id || randomUUID(),
              created_at: item.created_at || new Date().toISOString(),
              ...clone(item),
            }
            tableRows.push(newRow)
            resultRows.push(projectColumns(table, newRow, op.selectClause, state))
          }
        }
        return { data: op.hasReturnSelect ? resultRows : null, error: null }
      }

      if (op.type === 'update') {
        if (table === 'profiles' && state.hooks.failProfilesUpdate) {
          return { data: null, error: { message: 'Simulated profiles update failure' } }
        }
        if (table === 'vocabularies' && state.hooks.failVocabUpdate) {
          return { data: null, error: { message: 'Simulated vocabularies update failure' } }
        }
        if (
          table === 'topics' &&
          state.hooks.failTopicsMissingIsDeleted &&
          op.payload &&
          'is_deleted' in op.payload
        ) {
          return {
            data: null,
            error: {
              code: '42703',
              message: 'column topics.is_deleted does not exist',
            },
          }
        }

        const updated = []
        for (let i = 0; i < tableRows.length; i++) {
          if (matchesFilters(tableRows[i])) {
            tableRows[i] = { ...tableRows[i], ...clone(op.payload) }
            updated.push(projectColumns(table, tableRows[i], op.selectClause, state))
          }
        }

        if (op.expectSingle) {
          if (updated.length === 0) {
            return {
              data: null,
              error: { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' },
            }
          }
          return { data: updated[0], error: null }
        }
        if (op.expectMaybeSingle) {
          return { data: updated[0] ?? null, error: null }
        }
        return { data: op.hasReturnSelect ? updated : null, error: null }
      }

      if (op.type === 'delete') {
        const removed = []
        for (let i = tableRows.length - 1; i >= 0; i--) {
          if (matchesFilters(tableRows[i])) {
            removed.push(tableRows[i])
            tableRows.splice(i, 1)
          }
        }
        return { data: op.hasReturnSelect ? removed : null, error: null }
      }

      return { data: null, error: null }
    }

    const builder = {
      select(cols = '*') {
        op.selectClause = cols
        if (op.type !== 'select') op.hasReturnSelect = true
        return builder
      },
      insert(payload) {
        op.type = 'insert'
        op.payload = payload
        return builder
      },
      update(payload) {
        op.type = 'update'
        op.payload = payload
        return builder
      },
      upsert(payload, options = {}) {
        op.type = 'upsert'
        op.payload = payload
        op.upsertOptions = options
        return builder
      },
      delete() {
        op.type = 'delete'
        return builder
      },
      eq(col, val) {
        op.filters.push({ kind: 'eq', col, val })
        return builder
      },
      neq(col, val) {
        op.filters.push({ kind: 'neq', col, val })
        return builder
      },
      ilike(col, val) {
        op.filters.push({ kind: 'ilike', col, val })
        return builder
      },
      order(col, opts = { ascending: true }) {
        op.orderBy = { col, ascending: opts.ascending !== false }
        return builder
      },
      limit(n) {
        op.limitCount = n
        return builder
      },
      single() {
        op.expectSingle = true
        return execute()
      },
      maybeSingle() {
        op.expectMaybeSingle = true
        return execute()
      },
      then(onFulfilled, onRejected) {
        return execute().then(onFulfilled, onRejected)
      },
    }

    return builder
  }

  function makeStorage(roleContext) {
    return {
      async listBuckets() {
        return { data: Array.from(state.buckets.values()), error: null }
      },
      async createBucket(name, opts) {
        state.buckets.set(name, { name, ...opts })
        return { data: { name }, error: null }
      },
      from(bucketName) {
        return {
          async upload(filePath, body, options) {
            state.storageLogs.push({ roleContext, op: 'upload', bucketName, filePath, options })
            state.storageObjects.set(`${bucketName}/${filePath}`, {
              body,
              contentType: options?.contentType,
            })
            return { data: { path: filePath }, error: null }
          },
          getPublicUrl(filePath) {
            return {
              data: {
                publicUrl: `https://mock.supabase.co/storage/v1/object/public/${bucketName}/${filePath}`,
              },
            }
          },
          async remove(paths) {
            state.storageLogs.push({ roleContext, op: 'remove', bucketName, paths: clone(paths) })
            for (const p of paths) {
              state.storageObjects.delete(`${bucketName}/${p}`)
            }
            return { data: paths, error: null }
          },
        }
      },
    }
  }

  const tokenToUserId = new Map(Object.entries(seed.tokens || {}))

  const supabaseAdmin = {
    auth: {
      async getUser(token) {
        const uid = tokenToUserId.get(token)
        if (!uid) return { data: { user: null }, error: { message: 'Invalid JWT' } }
        const user = state.authUsers.find((u) => u.id === uid)
        if (!user) return { data: { user: null }, error: { message: 'User not found' } }
        return { data: { user: clone(user) }, error: null }
      },
      admin: {
        async getUserById(uid) {
          const user = state.authUsers.find((u) => u.id === uid)
          if (!user) return { data: { user: null }, error: { message: 'User not found' } }
          return { data: { user: clone(user) }, error: null }
        },
      },
    },
    from: (table) => makeQueryBuilder(table, 'admin'),
    storage: makeStorage('admin'),
  }

  const supabase = {
    auth: {
      async getUser() {
        if (state.hooks.failGetUserOnce) {
          const err = state.hooks.failGetUserOnce
          state.hooks.failGetUserOnce = null
          throw err
        }
        if (state.networkErrorOnGetUser) {
          throw state.networkErrorOnGetUser
        }
        return { data: { user: clone(state.currentUser) }, error: null }
      },
      async getSession() {
        const session = state.currentUser
          ? {
              user: clone(state.currentUser),
              access_token: state.currentSessionToken || 'user-jwt',
            }
          : null
        return { data: { session }, error: null }
      },
      async signOut() {
        emitAuthChange('SIGNED_OUT', null, null)
        return { error: null }
      },
      onAuthStateChange(cb) {
        state.authListeners.add(cb)
        return {
          data: {
            subscription: {
              unsubscribe() {
                state.authListeners.delete(cb)
              },
            },
          },
        }
      },
    },
    from: (table) => makeQueryBuilder(table, 'client'),
    storage: makeStorage('client'),
    channel(name) {
      const ch = {
        name,
        on() {
          return ch
        },
        subscribe() {
          return ch
        },
      }
      return ch
    },
    removeChannel() {
      return Promise.resolve('ok')
    },
  }

  return {
    state,
    supabaseAdmin,
    supabase,
    tokenToUserId,
    emitAuthChange,
  }
}
