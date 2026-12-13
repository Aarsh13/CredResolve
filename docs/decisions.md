# Decision log

| Considered | Implemented decision | Reason and trade-off |
| --- | --- | --- |
| Separate SPA, API service, and managed data store | One Node.js application, browser modules, and SQLite | The initial repo was empty. One process leaves time to validate the full workflow and minimizes setup for reviewers. SQLite and an in-process lock assume a single app instance. |
| Agent framework with unbounded tool loops | Structured next-turn planning with a fixed tool dispatcher and deterministic state transitions | The planner can change classification and reads when evidence changes. The server can explain and enforce every privileged transition. |
| External model as a required dependency | OpenAI adapter plus a disclosed deterministic provider | The evaluation can run without credentials. The rules cover the local sandbox and have limited understanding of unseen phrasing. |
| Generic patch execution | Request-scoped SQL candidate and independently reconciled regression data | The implementation runs a real alternative query and exposes failures. New applications or fix families require explicit integrations and test runners. |
| Vector retrieval | SQLite records with token overlap, scope checks, and current/superseded labels | The small dataset is inspectable and reproducible. Semantic matching across substantially different phrasing remains limited. |
| Mutable PRD and implicit approval | Immutable PRD snapshots, attributed conflicts, and approval for the current version | Late stakeholder input can invalidate delivery permission while preserving decisions, earlier requirements, and tickets. |
| GitHub and ticketing integrations | Local pull request proposal and first-party ticket tracking | Reviewers can see evidence and status changes immediately. External submission and status synchronization require dedicated credentials and integration work. |
| External alerts | Persisted in-app reminders for pending work | The app can follow up with the actor in the shared workflow without delivering messages to external people or systems. |
