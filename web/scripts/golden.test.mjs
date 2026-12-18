import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { oneHop } from '../src/pages/career/oneHop.ts';

test('Atlas includes every direct neighbor, retaining connections within the local graph', () => {
  const edges = Array.from({ length: 37 }, (_, index) => ({
    source: 'neighbor-' + index, target: 'center', weight: index / 40,
  }));
  edges.push(
    { source: 'center', target: 'neighbor-1', weight: 1 },
    { source: 'neighbor-1', target: 'neighbor-2', weight: 0.5 },
    { source: 'neighbor-2', target: 'outside', weight: 0.7 },
    { source: 'center', target: 'center', weight: 0.9 },
  );
  const local = oneHop('center', edges);
  assert.equal(local.ids.length, 37);
  assert.equal(local.ids[0], 'neighbor-1');
  assert.equal(local.links.length, 39);
  assert.ok(!local.neighbors.has('outside'));
  assert.deepEqual(oneHop('outside', edges).ids, ['neighbor-2']);
  assert.deepEqual(oneHop('isolated', edges).ids, []);
});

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
