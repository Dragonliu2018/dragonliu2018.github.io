import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';

const source = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');

function worker() {
  const handlers = {};
  const deleted = [];
  const caches = {
    keys: async () => ['vr-runtime-old', 'other-project', 'dragon-blog-runtime-old', 'dragon-blog-runtime-v1', 'dragon-blog-offline-v1'],
    delete: async key => { deleted.push(key); },
  };
  runInNewContext(source, {
    URL, caches,
    self: {
      location: { origin: 'https://dragonliu2018.github.io' },
      clients: { claim: async () => {} },
      addEventListener: (type, handler) => { handlers[type] = handler; },
    },
  });
  return { handlers, deleted };
}

test('activation only removes obsolete caches belonging to this blog', async () => {
  const { handlers, deleted } = worker();
  let pending;
  handlers.activate({ waitUntil: promise => { pending = promise; } });
  await pending;
  assert.deepEqual(deleted, ['dragon-blog-runtime-old']);
});

test('clear cache preserves vibe-reading and other projects on the same origin', async () => {
  const { handlers, deleted } = worker();
  let pending;
  handlers.message({ data: { type: 'CLEAR_CACHE' }, waitUntil: promise => { pending = promise; } });
  await pending;
  assert.deepEqual(deleted, ['dragon-blog-runtime-old', 'dragon-blog-runtime-v1', 'dragon-blog-offline-v1']);
});

test('root worker leaves requests for the original project blog untouched', () => {
  const { handlers } = worker();
  for (const path of ['/vibe-reading', '/vibe-reading/', '/vibe-reading/articles/demo']) {
    handlers.fetch({
      request: { method: 'GET', url: `https://dragonliu2018.github.io${path}` },
      respondWith: () => assert.fail('intercepted original blog'),
    });
  }
});
