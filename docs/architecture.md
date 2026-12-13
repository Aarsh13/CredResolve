# CredResolve architecture

```mermaid
flowchart LR
    U[Requester or reviewer] --> H[Browser workspace and HTTP API]
    H --> W[Request agent]
    W --> P[OpenAI planner or demo rules]
    P --> W
    W --> T[Allowlisted tools]
    H --> D[(SQLite)]
    W --> D
    T --> D
    T --> S[Scoped collection candidate and dialer configuration]
    H --> R[Role and approval checks]
    R --> W
```

## Request turn

1. The API authenticates a cookie session and verifies access to the request. A transaction stores the message and a pointer to the pending turn. The API returns the request ID.
2. The planner returns a provisional category and confidence, facts tied to exact quotes, remaining questions, and selected read tools. It sees the original title, structured facts, conflicts, and at most 14 recent messages. Earlier accepted context is available in the fact store and transcript.
3. The agent stores fact provenance and flags competing statements. It executes the selected allowlisted reads alongside the minimum checks required for that workflow. SQLite records the start, result, and duration of each execution. The engine assigns `Duplicate` based on retrieval evidence.
4. The workflow advances to a targeted clarification, sandbox investigation, product draft, policy explanation, duplicate link, or handoff. A bounded provider call can populate the PRD from attributed facts, current knowledge, and the previous draft.
5. Human reviews use separate authenticated API actions. The role gate and current artifact version must match. Approval, ticket creation, and the resulting status update are written in one transaction.

## Engineering sandbox

The collection dashboard runs a parameterized SQLite total against named transaction fixtures. A separate reconciliation table holds reference totals. The investigation compares records, logs, current source, and the reference before it stages an alternative query. The candidate is data attached to a single request scope. Tests execute the candidate query and compare the result with the independent snapshot and payment-status invariants. A passing candidate can be approved to produce an isolated preview. The requester confirms the preview against the original report.

The Pune fixture includes a posted reversal. The first candidate filters to settled payments, which drops that reversal and fails two checks. The agent records the corrected hypothesis and escalates with the failed expectations, actual result, transaction ID, and next investigation step.

The dialer path reads a versioned sandbox configuration, observed allowed and blocked calls, and the applicable fictional policy. It changes the provisional category when these sources agree. Conflicting or insufficient evidence goes to the Operations owner.

## Product delivery

A PRD requires an attributed problem, affected user, and expected outcome. It includes proposals, alternatives, requirements, user stories, acceptance criteria, dependencies, edge cases, success metrics, and open questions. A stakeholder conflict exposes all options, blocks approval, and requires an authorized reviewer to record the selected statement and rationale. A new draft supersedes old approvals and tickets while retaining earlier versions and decisions.

An approved PRD creates local tickets with owners, dependencies and acceptance criteria. Engineering updates progress and blockers. Completing all active tickets requests outcome validation. Rejected validation reopens the request and records the feedback.

## Optional connectors

Engineering can publish a ticket to a configured GitHub repository and explicitly sync its open or closed status. An approved sandbox candidate can be published as a draft PR on a generated branch. The draft adds a scoped fixture that the proposal checker executes against the reconciliation snapshot. The audit records the confirmed remote artifact.

Engineering can attach evidence from an operator-configured HTTPS endpoint. The connector sends a component and optional date with a read-only credential, accepts structured observations with references, and records the result on the request. It has no write operation or arbitrary URL selection.

## State and recovery

| Record | Storage |
| --- | --- |
| Request state | JSON aggregate with lifecycle, owner, facts, conflicts, artifact versions, approvals, tickets, blockers and candidate |
| Conversation | Ordered SQLite records with actor, role and timestamp |
| Audit | Append-only application events for decisions, tools, provider calls, approvals and workflow changes |
| Knowledge | Seeded document revisions and resolved incident material, with current or superseded status |
| Sandbox | SQLite transactions, reference totals and application logs plus the dialer configuration file |
| Session | SHA-256 token digest and expiry in SQLite |

The server uses one in-process lock per active request and serializes SQLite state mutations. A restart leaves the pending message recoverable through the retry action. Provider errors fall back to labeled demo rules. Automatic follow-ups write an in-app reminder once per distinct pending action while the server is running. The requester can also record a follow-up immediately.

## Access and operating costs

Requester visibility is limited to their own requests. Engineering and Product Manager accounts share access to work in this single workspace. Product Managers approve PRDs and decide conflicts. Engineers approve sandbox proposals and manage tickets. Administrators can exercise both roles. The requester or Administrator confirms outcomes. Historical lookup uses requester-visible scope even when staff contribute.

The planner has a 12-second deadline and a completion cap. A second request is made only for a PRD draft that reaches the drafting gate. Provider events record latency and tokens when available. Tool logs distinguish execution errors from a successfully executed regression suite whose assertions failed.
