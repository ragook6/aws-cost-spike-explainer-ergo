// Offline tests: the Bedrock client is stubbed, so no AWS calls are made.
const test = require('node:test');
const assert = require('node:assert');
const Module = require('node:module');
const event = require('../events/event.json');

let calls = [];
const realLoad = Module._load;
Module._load = function (name, ...rest) {
  if (name !== '@aws-sdk/client-bedrock-runtime') return realLoad.call(this, name, ...rest);
  return {
    ConverseCommand: class { constructor(input) { this.input = input; } },
    BedrockRuntimeClient: class {
      async send(cmd) {
        calls.push(cmd.input);
        return {
          usage: { inputTokens: 276, outputTokens: 948 }, metrics: { latencyMs: 1 },
          stopReason: 'end_turn', output: { message: { content: [{ reasoningContent: {} }, { text: 'ok' }] } },
        };
      }
    },
  };
};
const { handler } = require('../lambda/index.js');
test.beforeEach(() => { calls = []; });

test('flags only CloudWatch in the sample data', async () => {
  const out = await handler(event);
  assert.deepStrictEqual(out.flagged, [
    { service: 'Amazon CloudWatch', prev_usd: 18, curr_usd: 64, delta_usd: 46, pct_change: 255.6 },
  ]);
  assert.strictEqual(out.estInferenceUsd, 0.003432);
  assert.strictEqual(out.explanation, 'ok');
});

test('gives the model no tools', async () => {
  await handler(event);
  assert.strictEqual(calls.length, 1);
  assert.strictEqual(calls[0].toolConfig, undefined);
});

test('needs both thresholds, and skips the model when nothing is flagged', async () => {
  const out = await handler({ csv: 'service,prev,curr\nSmall,2,10\nLarge,1000,1100\n' });
  assert.deepStrictEqual(out.flagged, []);
  assert.strictEqual(calls.length, 0);
});
