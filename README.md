# Orar IESC

A web app for the IESC faculty timetable. Upload the official Excel file, pick your group and subgroup, and see your week. You can then attend classes in other groups as **swaps** (instead of your own) or **extras** (make-up / supplementary sessions). Courses with mandatory attendance can be **locked** so they're never moved.

- **Backend:** Python 3.12 · FastAPI · SQLAlchemy · SQLite · openpyxl
- **Frontend:** React 19 · TypeScript · Vite · Tailwind CSS v4 (light/dark, mobile-first)
- **Deploy:** one Docker image (frontend built in), docker-compose, optional Caddy for automatic HTTPS

---

## Features

| | |
|---|---|
| **Automatic updates** | Every 6 hours the server checks the [faculty timetable page](https://iesc.unitbv.ro/ro/studenti/consult%C4%83-orarul.html), follows the *Orar licență și masterat (rev. N)* link and imports the file if its content is new (Settings → *Verifică acum* runs it on demand). Only `TARGET_YEAR` / `TARGET_SPECIALIZATION` (default: year 4, AIA) are imported. |
| **Selective reset** | A new revision is compared course by course (course + type, e.g. *SVA laborator*) with the previous one for the tracked groups. Swaps, extras and *prezență obligatorie* marks are removed only for the courses whose day, time, room, professor or audience changed; everything else is kept. If nothing changed, nothing is touched. Each profile then sees a one-time in-app notice listing the changes and what was reset. Locked courses (per course + type) are always kept. |
| **Excel import** | Parses the IESC layout: day headers, time slots (`8:00-10:00` or the official `8,00-9,50`), group / subgroup columns, `par`/`impar` week column — or, in the official file which has none, the row order (1st row of a subgroup = odd week, 2nd = even), cells like `SD, L, VI1B, Pitu_C_L`. Merged cells are expanded the way the faculty uses them (merged over a group = whole group every week, over a subgroup = that subgroup every week, single cell = one parity only). Upload new revisions any time; old ones are kept and can be re-activated. |
| **Profiles** | Several students can each create a profile and switch between them. Each profile stores group, subgroup, theme, locked courses and cross-schedule changes. |
| **Settings view** | Profile management, group/subgroup, calendar info (today's week and its type), theme (System / Light / Dark), locked courses, list of your changes, timetable file management. |
| **Dashboard** | Week grid on desktop, one day at a time on phones, with real calendar dates (12 oct, 13 oct …). Previous / next week buttons (or ← →, `T` for today) and an **Azi** button. Today highlight, colour per class type, overlap warnings. |
| **Automatic par/impar** | The week type is computed from the date in Romanian time (Europe/Bucharest), counting whole Mon–Sun weeks from a configurable anchor week (default: 5–11 Oct 2026 = odd). Navigating to any week picks the right type automatically. |
| **Romanian UI** | All interface text, buttons, messages and server errors are in Romanian. |
| **Cross-scheduling** | Tap one of your classes to see the same course and type in other groups/subgroups (this week type or both), with overlap detection, then **Swap to this** or **Add as extra**. "Apply to both weeks" creates the matching change for the other parity. Tap an empty slot to see what other groups have then. **Explore** searches every class by course, professor, room, group, day or type. |
| **Prezență obligatorie** | Mark any single activity of yours (course, seminar, lab or project) as mandatory with the lock button on its card, from its detail sheet, or manage the list in Settings. A mandatory activity stays with your group: it can't be swapped, and no class from another group can be added on top of it, not even with "add anyway". Overlapping classes are shown as *Indisponibilă* with the reason. Marking an activity removes any existing change that contradicts it. Classes you moved in or added from another group can be marked too: the swap/extra is then locked in place (it can't be undone, cleared or removed by a course lock until you unmark it), and a change made for both weeks is marked as a pair. Marked cards get an amber outline and an **Obligatoriu** badge. |
| **Course locking** | Lock a course per type (e.g. *SD Lab* but not *SD Course*). Locked classes can't be swapped, and the same course can't be pulled from other groups. This is enforced server-side, and locking a course removes any existing changes for it. |
| **Survives re-uploads** | Changes refer to classes by day, time, group and course, not database IDs, so a corrected timetable keeps your swaps. Changes that no longer match get flagged for review. |

---

## Project structure

```
APP_Orar/
├── backend/
│   ├── app/
│   │   ├── main.py            # FastAPI app, SPA serving, security headers
│   │   ├── config.py          # env-based settings
│   │   ├── database.py        # SQLAlchemy engine/session (SQLite WAL)
│   │   ├── models.py          # Schedule, ClassSession, Profile, Override
│   │   ├── schemas.py         # Pydantic request/response models
│   │   ├── parser.py          # IESC Excel parser (merged cells, par/impar…)
│   │   ├── services.py        # timetable, alternatives, conflicts, locks
│   │   ├── deps.py            # shared FastAPI dependencies
│   │   └── routers/
│   │       ├── catalog.py     # /api/health, /api/meta, /api/classes (search)
│   │       ├── schedules.py   # upload / list / activate / delete Excel files
│   │       └── profiles.py    # profiles, timetable, alternatives, overrides
│   ├── tests/                 # pytest suite against the real timetable file
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── api.ts             # typed API client
│   │   ├── store.tsx          # app state: profiles, theme, toasts
│   │   ├── App.tsx            # shell, navigation (top bar / bottom tabs)
│   │   ├── views/             # ScheduleView, ExploreView, SettingsView
│   │   ├── components/        # Timetable, class cards, sheets, forms, UI kit
│   │   └── lib/format.ts      # labels, colours, week parity helpers
│   └── index.html, vite.config.ts, package.json
├── deploy/Caddyfile           # HTTPS reverse proxy (optional)
├── Dockerfile                 # multi-stage: node build → python runtime
├── docker-compose.yml
└── .env.example
```

---

## Deploy on a Hetzner VPS

Any small instance works (e.g. CX22, Ubuntu 24.04).

**1. Install Docker** (as root on the server):

```bash
curl -fsSL https://get.docker.com | sh
```

**2. Firewall** (Hetzner Cloud Firewall or `ufw`): allow 22, 80, 443 (and 8000 only if you skip HTTPS).

```bash
ufw allow OpenSSH && ufw allow 80,443/tcp && ufw allow 443/udp && ufw enable
```

**3. Copy the project** to the server (e.g. `git clone`, or `rsync -av --exclude node_modules --exclude .venv ./ root@SERVER:/opt/orar/`), then:

```bash
cd /opt/orar
cp .env.example .env
nano .env   # set UPLOAD_TOKEN, and DOMAIN for HTTPS
```

**4a. Start with automatic HTTPS** (point a DNS A record for `DOMAIN` at the server first):

```bash
docker compose --profile https up -d --build
```

Caddy gets a Let's Encrypt certificate automatically. Set `APP_BIND=127.0.0.1` in `.env` so port 8000 isn't public.

**4b. Or plain HTTP** (testing, or behind your own proxy):

```bash
docker compose up -d --build
```

Open `https://DOMAIN` (or `http://SERVER_IP:8000`), go to **Settings → Timetable file** and upload the `.xlsx`. If `UPLOAD_TOKEN` is set, the page asks for it.

### Operations

```bash
docker compose logs -f app                            # logs
git pull && docker compose --profile https up -d --build   # update
docker compose exec app python -c "import sqlite3; s=sqlite3.connect('/data/orar.db'); d=sqlite3.connect('/data/backup.db'); s.backup(d)"   # consistent DB snapshot
docker compose cp app:/data/backup.db ./orar-backup-$(date +%F).db  # copy it off the container
```

All state (SQLite database + uploaded files) lives in the `orar-data` volume.

### Configuration

| Variable | Default | Description |
|---|---|---|
| `UPLOAD_TOKEN` | *(empty)* | Required for uploading/activating/deleting timetable files (`X-Upload-Token` header). Empty = open. **Set this in production.** |
| `MAX_UPLOAD_MB` | `5` | Upload size limit |
| `WEEK_ANCHOR_DATE` | `2026-10-05` | Any date inside a week whose type you know |
| `WEEK_ANCHOR_PARITY` | `odd` | Type of that week: `odd`/`impar` or `even`/`par` |
| `TIMEZONE` | `Europe/Bucharest` | Timezone used for "today" |
| `TARGET_YEAR` / `TARGET_SPECIALIZATION` | `4` / `AIA` | Part of the faculty-wide file that is imported (empty = everything) |
| `AUTO_CHECK_HOURS` | `6` | Hours between checks of the faculty website (`0` = off) |
| `SOURCE_PAGE_URL` / `SOURCE_LINK_TEXT` | IESC timetable page / `Orar licență și masterat` | Page to check and the text of the Excel link to follow |
| `MAX_PROFILES` | `500` | Safety cap on profiles |
| `APP_BIND` / `APP_PORT` | `0.0.0.0` / `8000` | Host binding of the app container |
| `DOMAIN` | — | Domain for the Caddy HTTPS profile |
| `WEB_CONCURRENCY` | `1` | Uvicorn workers (one is plenty with SQLite) |
| `DATABASE_URL` | `sqlite:////data/orar.db` | Any SQLAlchemy URL. For PostgreSQL, add `psycopg[binary]` to `requirements.txt` |
| `CORS_ORIGINS` | *(empty)* | Comma-separated origins, only needed if the frontend is hosted elsewhere |

> **Note on privacy:** profiles have no passwords, by design (the brief asked for simple switchable profiles). Anyone who can open the site can see and switch profiles. Put the site behind HTTP basic auth in Caddy (`basic_auth` directive) if you need to restrict access.

---

## Local development

Requirements: Python 3.12, Node 20+.

```bash
# backend
cd backend
python3.12 -m venv .venv
.venv/bin/pip install -r requirements.txt pytest httpx
.venv/bin/uvicorn app.main:app --reload --port 8000
```

```bash
# frontend (separate terminal) — proxies /api to :8000
cd frontend
npm install
npm run dev        # http://localhost:5173
```

```bash
# tests
cd backend && .venv/bin/python -m pytest -q
```

### API overview

Interactive docs: `/api/docs`.

| Method | Path | |
|---|---|---|
| GET | `/api/meta` | active timetable, slots, groups/subgroups, courses, calendar (today, current week, anchor) |
| GET | `/api/calendar?date=YYYY-MM-DD` | week (Mon–Sun) containing the date and its type (`odd`/`even`) |
| GET/POST | `/api/schedules` | list / upload `.xlsx` (multipart `file`) |
| GET/POST | `/api/schedules/check` | last automatic-check result / check the faculty website now |
| GET | `/api/profiles/{id}/notifications[?unread=true]` | timetable-update notices |
| POST | `/api/profiles/{id}/notifications/read` | mark all notices read |
| POST/DELETE | `/api/schedules/{id}[/activate]` | switch / delete an upload |
| GET/POST | `/api/profiles` | list / create |
| PATCH/DELETE | `/api/profiles/{id}` | update settings (group, theme, `locked`, …) / delete |
| GET | `/api/profiles/{id}/timetable?date=YYYY-MM-DD` | effective timetable for that calendar week (type computed from the date; `?week=odd\|even` forces one) |
| GET | `/api/profiles/{id}/alternatives/{sessionId}` | same course+type in other groups |
| GET | `/api/classes?profile_id=&q=&week=&day=&start=&kind=&group=` | search all classes |
| GET/POST/DELETE | `/api/profiles/{id}/mandatory` | list / mark (`{"session_id"}`, any class in the schedule) / unmark (`?session_id=`, `?key=` or `?override_id=`) |
| GET/POST/DELETE | `/api/profiles/{id}/overrides[/{oid}]` | list / create (`swap`/`extra`, `both_weeks`, `force`) / remove |

### Excel format notes

The parser locates things by content, not fixed cell addresses: the row of `HH:MM-HH:MM` slots, day names above it (with or without diacritics), the `par`/`impar` column, and the group (`4LF432`-style), subgroup (single letter), year and specialization columns. Class types: `C` Course (curs), `S` Seminar, `L` Lab (laborator), `P` Project (proiect). A cell can hold several classes on separate lines. Every sheet in the workbook is read. Problems are reported as warnings in Settings.
