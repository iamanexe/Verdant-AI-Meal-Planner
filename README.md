# Verdant | AI Meal Planner

Verdant is a local-first nutrition workspace for keeping a food diary, comparing intake with personal goals, and planning meals with Google Gemini. The diary and dashboard run without an AI key.

## Screenshots

The screenshots show the desktop and mobile dashboard with a synthetic test account.

| Desktop | Mobile |
| --- | --- |
| ![Desktop dashboard with calorie targets, macro totals and weekly chart](docs/screenshots/desktop.png) | ![Mobile dashboard showing the responsive layout](docs/screenshots/mobile.png) |

## Run locally

Requirements are Docker Desktop with Compose v2 and a free local port. An existing checkout can keep its private `.env`.

```powershell
# For a new checkout only
if (!(Test-Path .env)) { Copy-Item .env.example .env }
notepad .env
```

Set `POSTGRES_PASSWORD` to a strong unique password and set `JWT_SECRET` to a random value of at least 32 characters. Keep `.env` local. The database password initializes a new volume. Retain the original credentials when reusing a populated volume.

```powershell
$env:APP_PORT = "8186"
docker compose up -d --build --wait
docker compose exec -T app alembic current
```

Open [Verdant](http://127.0.0.1:8186/ui/) or [Swagger UI](http://127.0.0.1:8186/docs). Docker Compose uses the `ai-meal-planner-nutrition` project and its own PostgreSQL volume. Existing project data on this laptop was imported from a verified dump into that volume and migrated to revision `0002`.

### Enable Gemini privately

1. In [Google AI Studio](https://aistudio.google.com/api-keys), create a key for a project on the **Free tier** with no billing enabled.
2. Open the local ignored `.env` in an editor. Add the value to `GEMINI_API_KEY=`. Keep the key out of chat messages, shell commands, commits, screenshots, and issue reports.
3. If the current PowerShell session has a stale override, run `Remove-Item Env:GEMINI_API_KEY -ErrorAction SilentlyContinue`. Then run `docker compose up -d --force-recreate app` from the same directory with `APP_PORT=8186`.

The app requests `gemini-3.1-flash-lite` through Google’s HTTPS API. It does not enable billing or fall back to another provider. Free-tier prompts may be used by Google to improve its products. Only the settings submitted on the planner form go to Google. AI nutrition values are estimates, and allergy suitability requires verification. [Gemini pricing and data use](https://ai.google.dev/gemini-api/docs/pricing#gemini-3.1-flash-lite) · [Structured outputs](https://ai.google.dev/gemini-api/docs/structured-output)

## Architecture

```mermaid
flowchart LR
    Browser["Browser · HTML, CSS, ES modules"]
    API["FastAPI · REST, JWT, Pydantic"]
    ORM["SQLAlchemy · psycopg"]
    DB[("PostgreSQL 17 · accounts, diary, profiles, plans")]
    AI["Gemini Flash-Lite · structured JSON"]
    Browser -->|"same-origin requests"| API
    API -->|"owner-scoped transactions"| ORM
    ORM --> DB
    API -->|"preferences and JSON schema"| AI
    AI -->|"validated before saving"| API
```

| Layer | Technology |
| --- | --- |
| Interface | Native HTML, CSS, ES modules, Fetch API |
| Runtime and API | Python 3.11, FastAPI, Uvicorn, Pydantic |
| Authentication | Argon2id, one-hour JWTs, account-scoped queries |
| Data | PostgreSQL 17, SQLAlchemy 2, psycopg 3, Alembic |
| AI | Gemini Developer API with structured JSON and server-side validation |
| Local runtime | Docker Compose with loopback binding and named database volume |

## API

The [OpenAPI document](http://127.0.0.1:8186/openapi.json) contains request and response schemas. Use a bearer token from `POST /auth/login` for protected routes.

| Method and path | Behavior |
| --- | --- |
| `GET /health`, `GET /ready` | Process health and database readiness |
| `POST /auth/register`, `POST /auth/login`, `GET /auth/me` | Account creation, token issue, and authenticated identity |
| `GET /food-logs?log_date=YYYY-MM-DD&offset=0&limit=10` | Paginated diary with totals across the entire day |
| `POST /food-logs`, `PUT /food-logs/{id}`, `DELETE /food-logs/{id}` | Create, replace, and delete an owned food entry |
| `POST /food-logs/sample` | Add clearly labeled sample foods to a selected date |
| `GET /nutrition/weekly?end=YYYY-MM-DD` | Seven daily totals ending on the selected date |
| `GET /profile`, `PUT /profile` | Retrieve and save personal goals and planner preferences |
| `GET /meal-plans/latest`, `POST /meal-plans` | Retrieve the latest plan or generate and save a new plan |
| `PUT /meal-plans/{id}/shopping/{item_id}` | Update a checklist item on an owned meal plan |

## Tests

Start a separate QA stack so the tests create synthetic accounts and logs in a dedicated database.

```powershell
$env:APP_PORT = "8187"
$env:GEMINI_API_KEY = " "
docker compose -p ai-meal-planner-qa up -d --build --wait
Get-Content tests/test_platform.py -Raw | docker compose -p ai-meal-planner-qa exec -T app python -
docker compose -p ai-meal-planner-qa exec -T app alembic check
node --check app/frontend/app.js
node --check app/frontend/api.js
```

The backend suite uses PostgreSQL for real API tests and a mocked Gemini transport for response validation and error mapping. To run the desktop and mobile Chromium flows, install `playwright-core` outside the project and set `PLAYWRIGHT_MODULE` to its module directory. Set `BROWSER_EXE` to a Chromium executable, such as Microsoft Edge. Run `node tests/browser.cjs` with the QA stack up. An optional `SCREENSHOT_DIR` points to an existing directory for new screenshots.

Live Gemini generation requires a free-tier key and remains to be verified with Google. The free-tier path and this local deployment do not provide production rate limiting or server-side token revocation.

## Repository

Source: [iamanexe/Verdant-AI-Meal-Planner](https://github.com/iamanexe/Verdant-AI-Meal-Planner).
