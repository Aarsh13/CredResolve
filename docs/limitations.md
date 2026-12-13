# Known limitations

- The first evaluation uses deterministic rules and a mocked OpenAI response contract. Running against a live provider requires an API key. The fixture results measure these scenarios and the tested invariants. Their sample sizes are shown in the report.
- Deterministic conversation parsing is strongest for the demonstrated workflows and explicitly labeled context. Keyword retrieval can miss paraphrased duplicates, and the system escalates unfamiliar applications for which it lacks authorized evidence tools.
- Collection candidates are executable, request-scoped SQL variants. The sandbox supports two branches and the included posting snapshots. A passing scoped change needs further regression coverage before use in a shared calculation.
- The dialer policy and operational evidence are fictional fixtures. The app can explain or refer policy exceptions within the request workflow.
- Pull request proposals and engineering tickets are local objects. Actual GitHub pull requests, external issue trackers, outbound notifications, and deployments are outside this MVP.
- Knowledge documents are seeded from source. The app persists conversations, superseded PRDs, approvals, and feedback. Source review, ingestion, fine-tuning, and vector retrieval would need separate implementations.
- Authentication supports local role accounts and a single shared workspace. A live rollout would need organization identity integration, workspace segregation, backup and retention policy, and external audit export.
- Automatic follow-ups run in the Node process and are displayed in the workspace. They resume on startup. For multiple replicas, use a shared durable job queue and database coordination for agent turns and reminders.
- Docker packaging is provided. The browser and HTTP workflows were verified directly on Node. A Docker engine was unavailable in the development environment.
