import type { DurableObjectStorage } from '@cloudflare/workers-types'
import type { DatabaseSync } from 'node:sqlite'

type Parameter = string | number | Uint8Array | null
type Row = Record<string, unknown>

export interface Statement {
  all(...params: Parameter[]): Row[]
  get(...params: Parameter[]): Row | undefined
  iterate(...params: Parameter[]): Iterable<Row>
  run(...params: Parameter[]): void
}

export interface Database {
  exec(sql: string): void
  prepare(sql: string): Statement
  transaction<T>(run: () => T): T
}

export function nodeDatabase(db: DatabaseSync): Database {
  return {
    exec: sql => db.exec(sql),
    prepare: sql => db.prepare(sql),
    transaction(run) {
      db.exec('BEGIN IMMEDIATE')
      try {
        const result = run()
        db.exec('COMMIT')
        return result
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    },
  }
}

export function cloudDatabase(storage: DurableObjectStorage): Database {
  return {
    exec: sql => storage.sql.exec(sql),
    prepare(sql) {
      const execute = (...params: Parameter[]) => storage.sql.exec(sql, ...params)
      return {
        all: (...params) => execute(...params).toArray(),
        get: (...params) => execute(...params).toArray()[0],
        iterate: execute,
        run: execute,
      }
    },
    transaction: run => storage.transactionSync(run),
  }
}
