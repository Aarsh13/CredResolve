export const scenarios = [
  { id: 'dashboard', category: 'Engineering', title: 'Incorrect collection totals', message: 'The collection dashboard is showing incorrect numbers.', prompt: 'Supply the metric, the branch, the date, and what the dashboard shows versus what reconciliation expected.' },
  { id: 'productivity', category: 'Product', title: 'Agent productivity', message: 'We need AI to improve agent productivity.', prompt: 'Describe which agents lose time, what they do manually, and how you would measure improvement.' },
  { id: 'calling_hours', category: 'Operations', title: 'Calls blocked after 7 PM', message: 'The system is not allowing agents to call customers after 7 PM. Please fix this.', prompt: 'Confirm the queue and local time. The sandbox includes a signed policy and dialer events.' },
  { id: 'conflict', category: 'Product', title: 'Conflicting export requirements', message: 'We need a daily report download for supervisors.', prompt: 'Give a concrete rule about whether supervisors can export customer phone numbers. Then switch to Meera Rao and provide a competing rule.' },
  { id: 'failing_fix', category: 'Engineering', title: 'A fix fails regression tests', message: 'The collection dashboard is showing incorrect numbers.', prompt: 'Use Pune on 2025-02-18 and compare the dashboard with the reconciled net collected metric. The sandbox includes a post-settlement reversal.' },
];

export const knowledge = [
  { id: 'COL-04', area: 'collections', title: 'Reconciled collection totals', status: 'current', revision: '3', body: 'The net collected metric sums settled payments and subtracts posted reversals against earlier settlements. Pending, failed, and void payments contribute zero. Filter by branch and posting date. Sandbox values are in INR.' },
  { id: 'COL-01', area: 'collections', title: 'Early gross collection dashboard design', status: 'superseded', revision: '1', body: 'Early dashboard mockups counted all initiated charges. COL-04 replaced this document when reconciliation was introduced.' },
  { id: 'OPS-17', area: 'dialer', title: 'Outbound calling hours for collections', status: 'current', revision: '4', body: 'The signed sandbox operations policy permits outbound collections calls from 09:00 inclusive to 19:00 exclusive in the customer local time zone. Calls outside the window are blocked. The collections queue has no approved exceptions. Policy changes require an operations policy owner.' },
  { id: 'OPS-09', area: 'dialer', title: 'Legacy dialer training notes', status: 'superseded', revision: '2', body: 'The old staff training notes referred to a 20:00 dialer limit. OPS-17 is the current policy.' },
  { id: 'CAP-21', area: 'productivity', title: 'Agent workflow capabilities', status: 'current', revision: '2', body: 'Agents close calls with a disposition form and free-text notes. The current dashboard reports call duration and disposition count. It does not separately report after-call work duration. Structured templates and a measurable baseline are potential prerequisites for an assistive feature.' },
  { id: 'SEC-08', area: 'exports', title: 'Report export access rules', status: 'current', revision: '1', body: 'Report exports require role-scoped access, an audit event, and field-level review for sensitive customer attributes. The policy owner must approve a field-level exception.' },
  { id: 'HIST-118', area: 'history', title: 'WhatsApp payment reminders stuck after template rejection', status: 'current', revision: '1', body: 'Resolved incident. Outbound WhatsApp payment reminders stayed queued after a provider rejected the unapproved reminder template. Replacing it with the approved version and replaying the queue cleared the incident.' },
];

export const payments = [
  ['TX-101', 'Mumbai', '2025-02-18', 'settled', 7000],
  ['TX-102', 'Mumbai', '2025-02-18', 'settled', 5000],
  ['TX-103', 'Mumbai', '2025-02-18', 'pending', 5000],
  ['TX-104', 'Mumbai', '2025-02-18', 'failed', 1000],
  ['TX-105', 'Mumbai', '2025-02-19', 'settled', 9200],
  ['TX-201', 'Pune', '2025-02-18', 'settled', 7700],
  ['TX-202', 'Pune', '2025-02-18', 'settled', 6300],
  ['TX-203', 'Pune', '2025-02-18', 'pending', 7500],
  ['TX-204', 'Pune', '2025-02-18', 'reversal', -2750],
  ['TX-205', 'Pune', '2025-02-18', 'failed', 1000],
];

export const reconciliation = [
  ['Mumbai', '2025-02-18', 12000], ['Mumbai', '2025-02-19', 9200], ['Pune', '2025-02-18', 11250],
];

export const applicationLogs = [
  ['collections', 'Mumbai', '2025-02-18', 'warn', 'COLLECTION_DRIFT', 'Dashboard query returned 18000 INR across 4 rows. Reconciliation snapshot reports 12000 INR.'],
  ['collections', 'Pune', '2025-02-18', 'warn', 'COLLECTION_DRIFT', 'Dashboard query returned 19750 INR across 5 rows. Reconciliation snapshot reports 11250 INR.'],
  ['dialer', 'collections', '2025-02-18', 'info', 'DIAL_WINDOW_BLOCK', 'Outbound collection call blocked at 19:06 Asia/Kolkata. Rule OPS-17 revision 4, queue collections, overrides 0.'],
  ['dialer', 'collections', '2025-02-18', 'info', 'DIAL_WINDOW_ALLOW', 'Outbound collection call allowed at 18:58 Asia/Kolkata. Rule OPS-17 revision 4.'],
];
