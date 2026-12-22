import test from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import { createHistoryStore } from '../../extension/scripts/viewedHistoryStore.mjs';

const post = (statusId, timestamp, extra = {}) => ({
  statusId, timestamp, url: `https://x.com/user/status/${statusId}`,
  username: 'User', textPreview: 'Post', ...extra
});

test('persists and deduplicates concurrent views across store instances, ordered by latest view', async () => {
  const indexedDB = new IDBFactory();
  const first = createHistoryStore(indexedDB);
  const second = createHistoryStore(indexedDB);
  await Promise.all([
    first.write([post('1', 10)]),
    second.write([post('2', 20)]),
    second.write([post('1', 30, { username: '', textPreview: '' })])
  ]);
  const result = await createHistoryStore(indexedDB).list();
  assert.deepEqual(result.map(item => [item.statusId, item.timestamp]), [['1', 30], ['2', 20]]);
  assert.equal(result[0].username, 'User');
  await first.write([post('1', 5, { isReply: true })]);
  assert.equal((await first.list())[0].timestamp, 30);
  assert.equal((await first.list())[0].isReply, true);
});

test('imports old history only once and clear prevents pending or later migration from restoring it', async () => {
  const store = createHistoryStore(new IDBFactory());
  const old = post('1', Date.now() - 1000);
  assert.equal(await store.needsMigration('https://x.com'), true);
  await store.write([old], 'https://x.com');
  assert.equal(await store.needsMigration('https://x.com'), false);
  await store.clear();
  await store.write([old]);
  await store.write([old], 'https://twitter.com');
  assert.deepEqual(await store.list(), []);
  await store.write([post('2', Date.now() + 1)]);
  assert.deepEqual((await store.list()).map(item => item.statusId), ['2']);
});
