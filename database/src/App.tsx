import { useEffect, useState } from 'react'
import DbDiagram from './dbdiagram/DbDiagram.tsx'
import type { DbNotes, DbPositions, DbSchema } from './wc/schema.ts'

const STARTER: DbSchema = {
  version: 1,
  tables: [
    {
      name: 'users',
      columns: [
        { name: 'id', type: 'int', primaryKey: true, autoIncrement: true },
        { name: 'email', type: 'varchar(255)', unique: true },
      ],
    },
    {
      name: 'orders',
      columns: [
        { name: 'id', type: 'int', primaryKey: true, autoIncrement: true },
        { name: 'user_id', type: 'int' },
      ],
    },
  ],
  relations: [{ from: { table: 'orders', column: 'user_id' }, to: { table: 'users', column: 'id' } }],
}

type Loaded = { schemas: DbSchema; positions?: DbPositions; notes?: DbNotes }

// data/<name>.json through the dev server (see vite.config.ts)
function save(name: 'schemas' | 'positions' | 'notes', doc: unknown) {
  fetch(`/api/db/${name}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(doc),
  }).catch((e) => console.error(`saving ${name} failed`, e))
}

export default function App() {
  const [loaded, setLoaded] = useState<Loaded>()
  const [error, setError] = useState<string>()

  useEffect(() => {
    fetch('/api/db')
      .then((res) => {
        if (!res.ok) throw new Error(`GET /api/db: ${res.status} (run it with vite dev)`)
        return res.json()
      })
      .then((data) =>
        setLoaded({
          schemas: data.schemas ?? STARTER,
          positions: data.positions ?? undefined,
          notes: data.notes ?? undefined,
        }),
      )
      .catch((e) => setError(String(e)))
  }, [])

  if (error) return <pre style={{ padding: 16 }}>{error}</pre>
  if (!loaded) return null

  return (
    // <DbDiagram /> fills its parent, which has to have a size
    <div style={{ height: '100vh' }}>
      <DbDiagram
        schemas={loaded.schemas}
        positions={loaded.positions}
        notes={loaded.notes}
        onSchemas={(doc) => save('schemas', doc)}
        onPositions={(doc) => save('positions', doc)}
        onNotes={(doc) => save('notes', doc)}
      />
    </div>
  )
}
