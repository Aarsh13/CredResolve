import { readableTools } from './tools.mjs';

export const categories = ['Bug', 'New feature', 'Enhancement', 'Configuration / operational issue', 'Duplicate'];

const factFields = {
  metric: 'Which metric looks wrong, such as net collected, and what should it include?',
  branch: 'Which branch or team is affected?',
  day: 'Which posting date was selected? Use YYYY-MM-DD if you can.',
  actual: 'What value or behavior did you actually observe?',
  expected: 'What value or behavior did you expect, and what is the reference for it?',
  queue: 'Which dialer queue was affected?',
  localTime: 'What was the customer’s local time when the call was blocked?',
  problem: 'What task or handoff causes the problem today?',
  users: 'Who is affected? Name the role or team that would use the change.',
  outcome: 'What would improve if we solved it? Share a measurable target or the metric you would track.',
  access: 'Which users should be able to export customer phone numbers?',
  steps: 'What steps lead to this result, and does it happen every time?',
  environment: 'Where does it happen? Include the application or environment if you know it.',
  onset: 'When did this start?',
};

const has = (text, pattern) => pattern.test(text);
const clean = (value) => value.trim().replace(/[.!?]$/, '').slice(0, 420);

function collectFacts(text, previousNeeds, area, category) {
  const facts = {};
  const add = (key, value, quote = value) => { if (value?.trim()) facts[key] = { value: clean(value), quote: quote.trim().slice(0, 600) }; };
  const branch = text.match(/\b(Mumbai|Pune)\b/i);
  if (branch) add('branch', branch[0]);
  const day = text.match(/\b\d{4}-\d{2}-\d{2}\b/);
  if (day) add('day', day[0]);
  const metric = text.match(/\b(net collect(?:ed|ions?)|gross collections?|collection total|recovery rate|payment count|settlement total)\b/i);
  if (metric) add('metric', metric[0]);
  const actual = text.match(/\b(?:actual(?:\s+(?:behavior|value|total|is))?|shows?|display(?:s|ed)?|we see|reported|stuck at)\s*[:=]?\s*(?:(?:INR|Rs\.?|₹)\s*)?([\d,]+(?:\.\d+)?)(?![\d-])/i);
  const expected = text.match(/\b(?:expected(?:\s+(?:behavior|value|total|is))?|should (?:show|be)|reconciliation(?:\s+(?:says|shows|reports|has|is))?|ledger (?:says|shows))\s*[:=]?\s*(?:(?:INR|Rs\.?|₹)\s*)?([\d,]+(?:\.\d+)?)(?![\d-])/i);
  if (actual) add('actual', actual[1], actual[0]);
  if (expected) add('expected', expected[1], expected[0]);

  if (area === 'dialer') {
    const queue = text.match(/\b((?:outbound\s+)?collections?|support|sales|servicing)\s+queue\b|\bqueue\s*(?:is|:|=)\s*([\w-]+)/i);
    const time = [...text.matchAll(/\b(?:[01]?\d|2[0-3]):[0-5]\d(?:\s*(?:am|pm|IST|Asia\/Kolkata))?\b|\b\d{1,2}\s*(?:am|pm)\b/gi)]
      .find((match) => !/\b(?:after|before|from|until)\s*$/i.test(text.slice(Math.max(0, match.index - 10), match.index)));
    if (queue) add('queue', queue[1] || queue[2], queue[0]);
    if (time) add('localTime', time[0]);
    const blocked = text.match(/\b(block(?:s|ed)?|not allowing|cannot call)\b/i);
    if (!facts.actual && blocked) add('actual', 'Outbound call blocked', text);
  }

  const clauses = text.split(/(?<=[.!?])\s+|;\s*|\n+/);
  for (const clause of clauses) {
    const label = clause.match(/^\s*(problem|pain point|users|affected users|goal|outcome|success metric|actual|expected|steps|environment|onset|branch|metric|queue|time)\s*[:=]\s*(.+)$/i);
    if (label) {
      const aliases = { 'pain point': 'problem', 'affected users': 'users', goal: 'outcome', 'success metric': 'outcome', time: 'localTime' };
      const field = label[1].toLowerCase();
      if (!facts[aliases[field] || field]) add(aliases[field] || field, label[2], clause);
    }
    if (['New feature', 'Enhancement'].includes(category)) {
      const user = clause.match(/\b(tier[- ]?1 agents|tier[- ]?2 agents|collections agents|collections supervisors|team leads|supervisors|call center agents|support agents|operations managers|support managers|new agents)\b/i);
      if (user && !facts.users) add('users', user[0], clause);
      if (!facts.problem && /\b(spend(?:s|ing)?|wast(?:e|es|ing)|struggl\w+|pain point|manually|manual(?:ly)? process|takes?\s+\d+|takes too long|copy(?:ing)?|retyp(?:e|ing)|cannot currently|can.t currently)\b/i.test(clause)) add('problem', clause);
      if (!facts.outcome && /\b(reduce|cut|improve|increase|target|measure|track|under|from \d+|fewer)\b/i.test(clause) && /(?:\d|after-call|completion time|error rate|success rate|turnaround|manual steps|median)/i.test(clause)) add('outcome', clause);
    }
    if (area === 'exports' && /\b(phone numbers?|contact numbers?|customer phones?|PII)\b/i.test(clause)) {
      if (/\b(?:never|must not|cannot|can't|exclude|mask|omit|disallow|without|forbid|should not|prohibit|redact|no phone)\b/i.test(clause)) add('access', 'Exclude customer phone numbers', clause);
      else if (/\b(?:include|allow|can|should|must|need|visible|unmasked)\b/i.test(clause)) add('access', 'Include customer phone numbers', clause);
    }
  }
  if (previousNeeds.length === 1 && !facts[previousNeeds[0]] && text.length >= 5 && text.length <= 280 && !text.includes('?') &&
      !['branch', 'day', 'actual', 'expected', 'queue', 'localTime', 'access'].includes(previousNeeds[0])) add(previousNeeds[0], text);
  return facts;
}

function inferArea(text) {
  if (/\b(after[- ]call|agent productivity|disposition|call notes|wrap[- ]up)\b/i.test(text)) return 'productivity';
  if (/\b(call(?:s|ing)? customers?|dialer|calling hours|collections queue|after 7\s*pm)\b/i.test(text)) return 'dialer';
  if (/\b(download|export|csv|xlsx)\b/i.test(text)) return 'exports';
  if (/\b(collection (?:dashboard|totals?|numbers?)|net collect(?:ed|ions)|reconciliation)\b/i.test(text)) return 'collections';
  return 'general';
}

function inferCategory(text, previous) {
  if (has(text, /\b(add|build|introduce|new feature|need (?:an? option|ai|a .* download)|option to download|should be able to)\b/i)) return ['New feature', 0.81, 'The request describes a capability or outcome the requester wants introduced.'];
  if (has(text, /\b(enhanc\w+|improv\w+|faster|more efficient|optimize|existing .* should)\b/i)) return ['Enhancement', 0.78, 'The request asks to improve an existing workflow or capability.'];
  if (has(text, /\b(incorrect|wrong|broken|not working|not matching|too slow|very slow|missing|not allowing|not receiving|fix|crash\w*|fails?|error|stuck|doesn.t work)\b/i)) return ['Bug', 0.72, 'The requester reports an unexpected result. The underlying cause remains provisional.'];
  if (has(text, /\b(configuration|permission|setting|policy|operational)\b/i)) return ['Configuration / operational issue', 0.75, 'The report describes a configuration, permissions, or operational policy question.'];
  return previous?.category ? [previous.category, previous.confidence, previous.reason] : [null, 0.35, 'The request does not give enough context for a reliable classification.'];
}

function needed(category, area, facts) {
  let fields = [];
  if (category === 'Bug' && area === 'collections') fields = ['metric', 'branch', 'day', 'actual', 'expected'];
  else if (['Bug', 'Configuration / operational issue'].includes(category) && area === 'dialer') fields = ['queue', 'localTime'];
  else if (category === 'Bug') fields = ['actual', 'expected', 'steps'];
  else if (['New feature', 'Enhancement'].includes(category)) fields = ['problem', 'users', 'outcome'];
  else if (!category) fields = ['problem', 'outcome'];
  return fields.filter((field) => !facts[field]).map((field) => ({ field, question: factFields[field] }));
}

export function rulePlan({ state, latest, messages }) {
  const humanMessages = messages.filter((message) => message.role !== 'agent');
  const initialText = `${state.title}\n${humanMessages[0]?.body || ''}`;
  const initialArea = inferArea(initialText);
  const area = initialArea === 'general' ? inferArea(humanMessages.map((message) => message.body).join('\n')) : initialArea;
  let [category, confidence, reason] = inferCategory(initialText, state.classification);
  if (/\b(?:correction|actually|to clarify)\b/i.test(latest.body)) [category, confidence, reason] = inferCategory(latest.body, { category, confidence, reason });
  const oldNeeds = state.classification?.missing?.map((item) => item.field) || [];
  const facts = collectFacts(latest.body, oldNeeds, area, category);
  const allFacts = { ...state.facts, ...facts };
  const missing = needed(category, area, allFacts);
  const tools = ['search_history', 'search_knowledge'];
  if (area === 'dialer' && allFacts.queue && allFacts.localTime) tools.push('inspect_logs', 'inspect_source');
  if (area === 'collections' && !missing.length) tools.push('inspect_records', 'inspect_logs', 'inspect_source');
  return { area, category, confidence, reason, facts, missing, tools, source: 'rules' };
}

export function normalizePlan(raw, rules, latest, state) {
  if (!raw || typeof raw.reason !== 'string' || !Array.isArray(raw.missing) || typeof raw.confidence !== 'number') throw new Error('Planner returned an invalid decision.');
  const confidence = Math.max(0, Math.min(1, raw.confidence));
  const category = confidence >= 0.58 && categories.includes(raw.category) && raw.category !== 'Duplicate' ? raw.category : null;
  const area = ['collections', 'dialer', 'productivity', 'exports', 'general'].includes(raw.area) && rules.area === 'general' ? raw.area : rules.area;
  const facts = { ...rules.facts };
  for (const [key, fact] of Object.entries(raw.facts || {}).slice(0, 18)) {
    if (!/^[a-zA-Z][a-zA-Z0-9_]{1,32}$/.test(key) || !fact || typeof fact.value !== 'string' || typeof fact.quote !== 'string') continue;
    if (fact.quote.trim().length < 3 || !latest.body.toLowerCase().includes(fact.quote.trim().toLowerCase())) continue;
    if (!Object.hasOwn(facts, key)) facts[key] = { value: clean(fact.value), quote: fact.quote.trim().slice(0, 600) };
  }
  const allFacts = { ...state.facts, ...facts };
  const modelNeeds = raw.missing.filter((item) => item && typeof item.question === 'string' && typeof item.field === 'string' && /^[a-zA-Z][a-zA-Z0-9_]{1,32}$/.test(item.field) && !Object.hasOwn(allFacts, item.field))
    .slice(0, 4).map((item) => ({ field: item.field, question: clean(item.question).replace(/[?]$/, '') + '?' }));
  const required = needed(category, area, allFacts);
  const missing = [...new Map([...modelNeeds, ...required].map((item) => [item.field, item])).values()].slice(0, 8);
  const tools = Array.isArray(raw.tools) ? raw.tools.filter((item) => readableTools.includes(item)).slice(0, 5) : [];
  return { area, category, confidence, reason: clean(raw.reason), facts, missing, tools, source: 'openai' };
}
