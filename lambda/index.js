const { BedrockRuntimeClient, ConverseCommand } = require('@aws-sdk/client-bedrock-runtime');
const client = new BedrockRuntimeClient({});
const SYSTEM = 'You are a FinOps assistant explaining a cost spike. You have no tools and no permission to create, modify, or delete AWS resources. Recommend read-only checks only. Use only the data provided. Keep the answer under 200 words.';
exports.handler = async (event) => {
  const rows = event.csv.split('\n').filter(l => l && !l.startsWith('#')).slice(1).map(l => {
    const [service, p, c] = l.split(','); const prev_usd = +p, curr_usd = +c, delta_usd = curr_usd - prev_usd;
    return { service, prev_usd, curr_usd, delta_usd, pct_change: +(delta_usd / prev_usd * 100).toFixed(1) };
  });
  const flagged = rows.filter(r => r.pct_change >= 50 && r.delta_usd >= 20);
  if (!flagged.length) return { flagged: [], message: 'No service met the rule.' };
  const notFlagged = rows.filter(r => !flagged.includes(r)).map(r => `${r.service} $${r.prev_usd} -> $${r.curr_usd} (+$${r.delta_usd}, ${r.pct_change}%)`).join('; ');
  const prompt = `Synthetic weekly AWS cost data (not real billing).\n\nDetection rule: flag a service when week-over-week spend rises at least 50% AND at least $20.\n\nFlagged:\n${flagged.map(r => JSON.stringify(r)).join('\n')}\n\nNot flagged: ${notFlagged}.\n\nReturn exactly three short sections:\n1. Observed facts - only what the data shows.\n2. Possible causes - clearly labeled as hypotheses.\n3. Prioritized checks - up to 5 read-only checks, most likely first.\n\nEnd with this sentence verbatim: "This CSV cannot establish the root cause; it only shows that CloudWatch spend increased."`;
  const t0 = Date.now();
  const res = await client.send(new ConverseCommand({ modelId: process.env.MODEL_ID, system: [{ text: SYSTEM }], messages: [{ role: 'user', content: [{ text: prompt }] }] }));
  const endToEndLatencyMs = Date.now() - t0;
  const u = res.usage;
  const metrics = { inputTokens: u.inputTokens, outputTokens: u.outputTokens, endToEndLatencyMs, bedrockLatencyMs: res.metrics?.latencyMs, estInferenceUsd: +(u.inputTokens * 1.1e-6 + u.outputTokens * 3.3e-6).toFixed(6) };
  console.log(JSON.stringify({ type: 'ergo_usage', ...metrics }));
  return { flagged, stopReason: res.stopReason, ...metrics, explanation: res.output.message.content.filter(b => b.text).map(b => b.text).join('\n') };
};
