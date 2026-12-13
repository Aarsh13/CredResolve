# CredResolve

CredResolve takes natural-language operations requests from clarification through investigation, product review, engineering handoff, or requester validation. It persists conversations, evidence, PRD revisions, tickets, and decisions in SQLite.

## Run locally

Install Node.js 22.17 or later, then run the following from the repository root.

```sh
npm start
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000). The loopback sandbox signs in as Anika Shah. Use the profile button to switch to an Engineer or Product Manager for reviews. The application has no npm runtime dependencies and creates `data/credresolve.sqlite` on first launch.

The default provider runs deterministic demo rules. To use OpenAI, copy `.env.example` to `.env` and set `OPENAI_API_KEY`. `OPENAI_MODEL` defaults to `gpt-4.1-mini`. The workspace labels the active provider, and the request audit records fallbacks, provider latency, and token usage. OpenAI mode sends the relevant request text and context to the configured provider. [OpenAI model reference](https://developers.openai.com/api/docs/models/gpt-4.1-mini)

| Setting | Default | Use |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | Bind address |
| `PORT` | `3000` | HTTP port |
| `DATABASE_PATH` | `data/credresolve.sqlite` | Persistent database path |
| `DEMO_MODE` | Enabled on loopback | Demo identities and scenario launchers |
| `FOLLOW_UP_HOURS` | `24` | Delay before an in-app reminder for a pending action |
| `COOKIE_SECURE` | `false` | Set to `true` behind HTTPS |

## Evaluate and demonstrate

```sh
npm test
npm run eval
```

`npm test` runs the HTTP suite against a disposable SQLite database. `npm run eval` also refreshes the report shown in the app. For a live model run, set `OPENAI_API_KEY` in `.env` and use `npm run eval -- --live --no-write`.

- [Demonstration script](docs/demo.md) with inputs and expected evidence for all five scenarios
- [Demonstration video](docs/credresolve-demo.mp4)
- [Evaluation cases](scripts/evaluate.mjs) and [recorded results](docs/evaluation-results.json)
- [Architecture](docs/architecture.md), [decision log](docs/decisions.md), and [known limitations](docs/limitations.md)

## Connect external services

The [integration guide](docs/integrations.md) lists the credentials and permissions for live OpenAI evaluation, GitHub Issues and draft PRs, and a read-only evidence service. Follow-ups stay in the workspace. The demo continues to run without credentials.

## Run on a shared instance

Set `DEMO_MODE=false`, provide `CREDRESOLVE_USERS` as a JSON array, and run a single Node process with a writable persistent volume for the SQLite file. Each account has an `id`, `name`, `role`, and unique `password` of at least 12 characters. Valid roles are `requester`, `engineer`, `product`, and `admin`. Supply credentials through the host secret manager and expose the service through an HTTPS reverse proxy that preserves the request host. Set `COOKIE_SECURE=true`. The `/healthz` endpoint checks SQLite connectivity.

```sh
docker build -t credresolve .
docker run --rm --env-file ./deployment.env -p 127.0.0.1:3000:3000 -v credresolve-data:/app/data credresolve
```

Supply deployment settings and account credentials in `deployment.env`. `COOKIE_SECURE=true` requires HTTPS access from the browser. The container runs as an unprivileged user and defaults to authenticated mode.

Run `npm run smoke:docker` with a running Docker Engine to build the image, start an isolated container with synthetic credentials, and verify that SQLite records survive container recreation.
