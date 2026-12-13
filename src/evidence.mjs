const componentPattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,59}$/;
const evidenceKinds = new Set(['log', 'api', 'record', 'source']);

function failure(message, status = 502) { return Object.assign(new Error(message), { status }); }

export function createEvidenceGateway({ endpoint, token, transport = fetch } = {}) {
  if (!token?.trim()) return null;
  const url = URL.parse(endpoint || '');
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new Error('Set EVIDENCE_ENDPOINT to an HTTPS endpoint and configure EVIDENCE_TOKEN.');
  }
  return {
    async inspect(component, day) {
      if (!componentPattern.test(component)) throw failure('Enter a service identifier with letters, numbers, dots, underscores, or hyphens.', 400);
      if (day && !/^\d{4}-\d{2}-\d{2}$/.test(day)) throw failure('Use YYYY-MM-DD for the evidence date.', 400);
      const target = new URL(url);
      target.searchParams.set('component', component);
      if (day) target.searchParams.set('day', day);
      let response;
      try {
        response = await transport(target, { method: 'GET', redirect: 'error', signal: AbortSignal.timeout(12000), headers: { Accept: 'application/json', Authorization: `Bearer ${token.trim()}` } });
      } catch {
        throw failure('The configured evidence service could not be reached.');
      }
      if (!response.ok) throw failure(`The evidence service returned HTTP ${response.status}.`);
      const stream = response.body?.getReader();
      if (!stream) throw failure('The evidence service returned an empty response.');
      let size = 0;
      const chunks = [];
      try {
        while (true) {
          const { done, value } = await stream.read();
          if (done) break;
          size += value.byteLength;
          if (size > 24000) {
            await stream.cancel();
            throw failure('The evidence response exceeded the maximum size.');
          }
          chunks.push(value);
        }
      } catch (error) {
        throw error.status ? error : failure('The configured evidence service response was interrupted.');
      }
      let report;
      try { report = JSON.parse(Buffer.concat(chunks).toString()); }
      catch { throw failure('The evidence service returned invalid JSON.'); }
      if (!Array.isArray(report?.observations)) throw failure('The evidence response must contain an observations array.');
      const observations = report.observations.slice(0, 12).map((entry) => {
        if (!evidenceKinds.has(entry?.kind) || typeof entry.reference !== 'string' || typeof entry.summary !== 'string' || !entry.reference.trim() || !entry.summary.trim()) {
          throw failure('Each observation needs a kind, a reference, and a summary.');
        }
        return { kind: entry.kind, reference: entry.reference.trim().slice(0, 130), summary: entry.summary.trim().slice(0, 650) };
      });
      return { component, day: day || null, observations };
    },
  };
}
