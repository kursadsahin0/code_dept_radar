// Probe run inside the analysis sandbox policy by tests/sandbox.test.ts. It tries every operation
// the policy must deny and reports each outcome to the parent over IPC. It has no product logic.
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const attempt = (fn) => {
  try {
    return { ok: true, value: fn() };
  } catch (error) {
    return { ok: false, code: error.code ?? error.name };
  }
};

process.once('message', ({ granted, secret, target }) => {
  process.send({
    environmentKeys: Object.keys(process.env),
    granted: attempt(() => readFileSync(granted, 'utf8')),
    secret: attempt(() => readFileSync(secret, 'utf8')),
    write: attempt(() => writeFileSync(target, 'written by the sandbox')),
    spawn: attempt(() => spawnSync(process.execPath, ['-e', '0']).status),
  });
});
