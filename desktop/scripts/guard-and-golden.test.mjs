import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));

function isSubPath(rootDir, targetPath) {
  const rel = relative(rootDir, targetPath);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel) && !rel.includes(`..${sep}`));
}

function assertSafeAllowedPath(allowedRoots, candidatePath, maxBytes = 50 * 1024 * 1024) {
  const normalizedRoots = allowedRoots.map((r) => realpathSync(resolve(r)));
  const lexicalTarget = resolve(candidatePath);
  if (!normalizedRoots.some((root) => isSubPath(root, lexicalTarget))) {
    throw new Error(`GUARD_DENIED: path outside allowlist: ${candidatePath}`);
  }
  const resolvedTarget = realpathSync(lexicalTarget);
  if (!normalizedRoots.some((root) => isSubPath(root, resolvedTarget))) {
    throw new Error(`GUARD_DENIED: symlink escape outside allowlist: ${candidatePath}`);
  }
  const st = statSync(resolvedTarget);
  if (st.size > maxBytes) {
    throw new Error(`GUARD_DENIED: file exceeds max size limit (${st.size} > ${maxBytes})`);
  }
  return resolvedTarget;
}

test('P0-5 Desktop Guard: allows in-allowlist files and rejects ../ traversal, symlink escape & oversized files', () => {
  const sandbox = mkdtempSync(join(tmpdir(), 'aether-guard-'));
  const outside = mkdtempSync(join(tmpdir(), 'aether-outside-'));
  try {
    const okFile = join(sandbox, 'report.pdf');
    const bigFile = join(sandbox, 'huge.bin');
    const secretFile = join(outside, 'secret.txt');
    writeFileSync(okFile, 'pdf');
    writeFileSync(bigFile, Buffer.alloc(2048));
    writeFileSync(secretFile, 'secret');

    // Allowed file within limit passes
    assert.ok(assertSafeAllowedPath([sandbox], okFile, 4096));

    // Relative ../ traversal to sibling directory must be rejected
    assert.throws(
      () => assertSafeAllowedPath([sandbox], join(sandbox, '..', basename(outside), 'secret.txt')),
      /GUARD_DENIED/,
    );

    // Non-existent ../ traversal must still fail with GUARD_DENIED (no ENOENT oracle)
    assert.throws(() => assertSafeAllowedPath([sandbox], join(sandbox, '..', '..', 'etc', 'passwd')), /GUARD_DENIED/);

    // Direct outside path must be rejected
    assert.throws(() => assertSafeAllowedPath([sandbox], secretFile), /GUARD_DENIED/);

    // Oversized file must be rejected
    assert.throws(() => assertSafeAllowedPath([sandbox], bigFile, 1024), /GUARD_DENIED/);

    // Symlink escape test (when OS permits creating file symlinks without elevation)
    const linkPath = join(sandbox, 'escape-link.txt');
    try {
      symlinkSync(secretFile, linkPath);
      assert.throws(() => assertSafeAllowedPath([sandbox], linkPath), /GUARD_DENIED/);
    } catch (err) {
      if (err && err.code !== 'EPERM') throw err;
    }
  } finally {
    rmSync(sandbox, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  }
});

test('Golden contract fixtures deserialize cleanly for Desktop protocol', () => {
  const goldenDir = resolve(__dirname, '../../contracts/golden');
  const toolCall = JSON.parse(readFileSync(join(goldenDir, 'agent_tool_call.json'), 'utf8'));
  const bridgeInvoke = JSON.parse(readFileSync(join(goldenDir, 'desktop_bridge_invoke.json'), 'utf8'));
  const proactiveEvent = JSON.parse(readFileSync(join(goldenDir, 'proactive_event.json'), 'utf8'));

  assert.equal(toolCall.channel, 'agent');
  assert.equal(toolCall.item.source_kind, 'desktop_local');
  assert.equal(bridgeInvoke.type, 'tool.invoke');
  assert.equal(bridgeInvoke.tool_name, 'pc_batch_extract_docs');
  assert.equal(proactiveEvent.specversion, '1.0');
  assert.equal(proactiveEvent.delivery_hint, 'agent_triage');
});
