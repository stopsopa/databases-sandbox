# databases-sandbox

A sandbox where I test the AI skills published with the
[stopsopa/databases](https://github.com/stopsopa/databases) repository. The point is to see whether an AI
agent gets from a skill everything it needs to use the component, without help, just pointed at the skill.

Skills tested here:

| Skill               | What it covers                                                                         |
| ------------------- | -------------------------------------------------------------------------------------- |
| `dbdiagram-react`   | `<DbDiagram />` React component (database diagram from JSON).                          |
| `dbdiagram-vanilla` | `<db-diagram>` web component (database diagram from JSON) in plain html, loaded from a CDN. |

## What is here

- `index.html`: the simplest page with `<db-diagram>` (built with the `dbdiagram-vanilla` skill). The schema,
  the positions and the notes are kept in localStorage (`db-diagram:schemas`, `db-diagram:positions`,
  `db-diagram:notes`).
- `server.py`: a minimal static server (Python standard library only) serving this directory.
- `xx.ts`: the [xx](https://github.com/stopsopa/xx) menu of this project.

## Run

```sh
xx static          # or: python3 server.py [port]
```

Then open http://localhost:8080.
