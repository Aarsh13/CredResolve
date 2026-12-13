# CredResolve demonstration

Start the app with `npm start`, open [the local workspace](http://127.0.0.1:3000), and begin as Anika Shah. The **Sandbox scenarios** cards submit the initial user message. The profile menu switches to Rahul Mehta for engineering review and Meera Rao for product review. In OpenAI mode, question wording and PRD prose can vary.

## 1. Ambiguous collection bug

1. Open **Incorrect collection totals**. The provisional bug classification asks for the metric, scope and comparison totals.
2. Reply `Net collected for Mumbai on 2025-02-18.` The agent retains those facts and requests the two totals.
3. Reply `The dashboard shows INR 18,000. Reconciliation says INR 12,000.`
4. Open **Investigation**. Inspect the transaction records, application logs, source, local proposal, and passing regression checks. The candidate returns **₹12,000**.
5. Switch to Rahul and approve the scoped sandbox proposal. Switch back to Anika, confirm the result against the independent reference, and show the **Resolved** status.

## 2. Ambiguous product request

1. Open **Agent productivity**. The agent asks about the workflow and challenges the assumption that it needs AI.
2. Reply `Collections agents spend eight minutes manually retyping notes after every call. Outcome: reduce median after-call work from eight minutes to five minutes without increasing missing disposition fields.`
3. Open **PRD**. Show the structured-template alternative, the measurable outcome, and the acceptance criteria.
4. Switch to Meera and approve. Open **Tickets** to show the two newly created local engineering tickets. Switch to Rahul and update a ticket to **Blocked** with a reason to show progress and follow-up.

## 3. Initial bug classification changes

1. Open **Calls blocked after 7 PM** and show the provisional **Bug** classification.
2. Reply `It is the collections queue. The call was blocked at 19:06 Asia/Kolkata.`
3. Open **Investigation** and expand the log and knowledge records. The 19:06 block matches the current OPS-17 revision. The 20:00 training notes are marked superseded. The final classification is **Configuration / operational issue**.

## 4. Two stakeholders disagree

1. As Anika, open **Conflicting export requirements**.
2. Reply `Supervisors manually copy the daily report into spreadsheets. Outcome: cut report preparation time from 20 minutes to 5 minutes. The download must include customer phone numbers.`
3. After PRD v1 appears, switch to Meera and reply `Customer phone numbers must never be included in supervisor downloads.`
4. Show both attributed statements, the superseded approval, and the pending stakeholder decision. Select Meera’s statement and record the rationale `Supervisors do not need contact fields to review aggregates.`
5. Open **PRD** and switch between versions. PRD v2 reflects the recorded decision. PRD v1 remains available.

## 5. A candidate fails tests

1. As Anika, open **A fix fails regression tests**.
2. Reply `Net collected for Pune on 2025-02-18. The dashboard shows INR 19,750. Reconciliation says INR 11,250.`
3. Open **Investigation** and inspect the handoff and test results. The candidate produces **₹14,000**, which misses posted reversal TX-204 and fails against the **₹11,250** reference. Show the **Escalated** status and the revised hypothesis in **Audit history**.
4. Reload the page to demonstrate that the evidence and conversation persist. Open **Evaluation** to review the reproducible test results.
