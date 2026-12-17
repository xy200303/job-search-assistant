import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));

test('Web golden contract fixtures match expected OpenAI Responses & Proactive Event schema', () => {
  const goldenDir = resolve(__dirname, '../../contracts/golden');
  const toolCall = JSON.parse(readFileSync(join(goldenDir, 'agent_tool_call.json'), 'utf8'));
  const proactiveEvent = JSON.parse(readFileSync(join(goldenDir, 'proactive_event.json'), 'utf8'));

  assert.equal(toolCall.channel, 'agent');
  assert.equal(toolCall.type, 'output_item.added');
  assert.equal(proactiveEvent.specversion, '1.0');
  assert.equal(proactiveEvent.type, 'property.fee.arrears_alert');
});
