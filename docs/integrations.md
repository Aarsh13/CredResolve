# Integration setup

Keep credentials in the ignored `.env` file for local use or in the deployment secret manager. Restart CredResolve after changing the configuration.

## OpenAI

Set `OPENAI_API_KEY` to a working project API key with model access and billing enabled. `OPENAI_MODEL` defaults to `gpt-4.1-mini`.

```sh
npm run eval -- --live --no-write
```

Live evaluation rejects fallback on model-driven turns. The app can still use the labeled demo provider if a regular request hits a provider error. [OpenAI API quickstart](https://developers.openai.com/api/docs/quickstart)

## GitHub

Set `GITHUB_REPOSITORY` to the authorized `owner/repo` and `GITHUB_TOKEN` to a fine-grained token scoped to that repository. Grant Contents, Issues, and Pull requests read/write access. Enable Issues on the repository. Set `GITHUB_PR_BASE` to a branch that already contains CredResolve and the proposal checker. If omitted, GitHub’s default branch is used. [GitHub token management](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens)

For the approved smoke-test target, use `GITHUB_REPOSITORY=Aarsh13/CredResolve` and `GITHUB_PR_BASE=credresolve-smoke-base`. A GitHub branch scopes a PR, while issues belong to the repository itself. Use synthetic request data for these tests. If the repository is empty, it needs its first commit before the PR can be opened.

1. As Engineering or Administrator, open **Tickets** on an approved product request, select **Publish to GitHub**, and confirm the destination and shared fields.
2. Use **Pull GitHub status** to import an open or closed issue state, or **Push status to GitHub** to reflect whether the local ticket is complete. In-app ticket blockers and progress remain local. GitHub represents this workflow as open or closed.
3. For the passing Mumbai scenario, approve the sandbox proposal as Engineering, then choose **Publish draft PR to GitHub** in **Investigation**. The branch adds a fixture that re-executes the staged candidate with `npm run sandbox:proposal -- <proposal.json>`. CredResolve records the confirmed link after GitHub returns the draft. Merge and deployment remain separate actions.

Each publication or sync is explicit and audited. Publishing a linked ticket again is blocked. On an interrupted issue creation, a retry looks for the original ticket marker among recent issues. On a PR retry, the app looks up the generated head branch, exact fixture contents, and existing pull request.

## Read-only investigation evidence

Set `EVIDENCE_ENDPOINT` to a fixed HTTPS URL and `EVIDENCE_TOKEN` to a credential restricted to reading sanitized observations. Share the endpoint URL and an example redacted response to validate a new provider. The service needs a `GET` endpoint that accepts `component` and optionally `day` in `YYYY-MM-DD` format.

```json
{
  "observations": [
    {
      "kind": "log",
      "reference": "INV-41",
      "summary": "Approval task timed out."
    }
  ]
}
```

Supported kinds are `log`, `api`, `record` and `source`. Choose **Fetch connected evidence** in **Investigation** as Engineering or Administrator. CredResolve sends only the entered component and date to the configured endpoint and attaches its observations with source references. Request participants can see those observations, so the endpoint must return summaries suitable for that audience.
