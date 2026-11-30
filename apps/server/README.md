<!-- [Diubah oleh Gemini - 2026-11-29] Dokumentasi API compile, proyek, dan setup @rakit/server (Fase 1 + Fase 2a) -->

# `@rakit/server`

Local compilation and project-storage server for Rakit Studio built with Fastify + TypeScript (`tsx`).
Invokes `arduino-cli` strictly as an isolated external child process (never linked), keeping all Arduino cores, libraries, and config inside `<repo>/.rakit/arduino`.

## Endpoints

Server listens strictly on **`127.0.0.1:5174`** (override port with `RAKIT_SERVER_PORT` or `PORT`). CORS permits only local development origins (`localhost`, `127.0.0.1`, `[::1]`).

### `GET /api/health`

Returns `arduino-cli` binary status/version and whether `arduino:avr` core and `Servo` + `HX711` libraries are installed in `.rakit/arduino`.

```bash
curl http://127.0.0.1:5174/api/health
```

### `POST /api/compile`

Accepts `CompileRequest` from `@rakit/shared` and returns `CompileResult`:

```json
{
  "files": {
    "Blink.ino": "void setup() { pinMode(13, OUTPUT); }\nvoid loop() { digitalWrite(13, HIGH); delay(500); digitalWrite(13, LOW); delay(500); }"
  },
  "fqbn": "arduino:avr:uno"
}
```

Behavior:
- Validates that `files` contains exactly one `.ino` file with safe filenames and FQBN (`arduino:avr:uno`).
- Writes sketch into an isolated temp folder matching the `.ino` basename and cleans it up in `finally`.
- Runs compilations one at a time via a FIFO serial queue with a 60-second process timeout.
- Parses GCC diagnostics back to 1-based line numbers relative to the user's sketch files, plus flash/RAM byte usage.

### Projects API (`/api/projects`, `/api/templates`)

Projects are stored under `RAKIT_PROJECTS_DIR` (default `<repo>/.rakit/projects/<id>/`) containing `project.json` (`ProjectFile` from `@rakit/shared`), `sketch.ino`, and `scene.json`.

- `GET /api/templates` — list available project templates from `examples/projects/`.
- `GET /api/projects` — list local projects (`id`, `name`, `board`, `updatedAt`).
- `POST /api/projects` — create a new project from a template (`{ template?: "sortir-tomat" | "blank", id?: string, name?: string }`).
- `GET /api/projects/:id` — load `{ id, project, sketch, scene, updatedAt }`.
- `PUT /api/projects/:id` — atomically save (`*.tmp.*` → `rename`) `project.json`, optional `sketch`, and optional `scene`, backing up previous versions to `*.bak`.
- Strict ID & filename validation rejects path traversal (`..`, `/`, `\`, encoded traversal) with HTTP `400`.

## Environment Variables

| Variable | Default | Purpose |
|---|---|---|
| `RAKIT_ARDUINO_CLI` | Auto (`PATH` / WinGet) | Explicit path to `arduino-cli` executable |
| `RAKIT_ARDUINO_DIR` | `<repo>/.rakit/arduino` | Isolated Arduino CLI data/config directory |
| `RAKIT_PROJECTS_DIR` | `<repo>/.rakit/projects` | Local working projects root directory |
| `RAKIT_SERVER_PORT` | `5174` | Local HTTP port on `127.0.0.1` |

## Setup & Scripts

```bash
# Install arduino:avr core and Servo + HX711 (Rob Tillaart, MIT) libraries into .rakit/arduino
npm run setup:arduino -w @rakit/server

# Start dev server (127.0.0.1:5174)
npm run dev -w @rakit/server

# Run server unit tests + example sketch & sortir-tomat E2E tests
npm test -w @rakit/server
```
