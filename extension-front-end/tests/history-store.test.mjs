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

test('removes only the requested history entry and rejects invalid IDs', async () => {
  const store = createHistoryStore(new IDBFactory());
  await store.write([post('1', 10), post('2', 20)]);
  await assert.rejects(store.remove('invalid'), /Invalid history status ID/);
  await store.remove('1');
  assert.deepEqual((await store.list()).map(item => item.statusId), ['2']);
  await store.remove('1');
});

test('preserves thread association when a reply is viewed outside its thread or older data arrives', async () => {
  const store = createHistoryStore(new IDBFactory());
  await store.write([post('2', 20, { isReply: true, threadId: '1' })]);
  await store.write([post('2', 30)]);
  await store.write([post('2', 10, { isReply: true, threadId: '3' })]);
  const [reply] = await store.list();
  assert.equal(reply.threadId, '1');
  assert.equal(reply.isReply, true);
  assert.equal(reply.timestamp, 30);
});

test('retains available images and full text across partial and older views', async () => {
  const store = createHistoryStore(new IDBFactory());
  const images = [{ type: 'image', url: 'https://pbs.twimg.com/media/photo.jpg' }];
  await store.write([post('1', 10, { handle: '@user', text: 'Complete text', profileImageUrl: 'https://pbs.twimg.com/profile_images/a.jpg', mediaItems: images, metrics: { likes: '5', replies: '2' } })]);
  await store.write([post('1', 20, { handle: '', text: '', profileImageUrl: '', mediaItems: [], metrics: { likes: '6' } })]);
  await store.write([post('1', 5, { handle: '@old', text: 'Old text', mediaItems: [] })]);
  const [entry] = await store.list();
  assert.equal(entry.handle, '@user');
  assert.equal(entry.text, 'Complete text');
  assert.equal(entry.profileImageUrl, 'https://pbs.twimg.com/profile_images/a.jpg');
  assert.deepEqual(entry.mediaItems, images);
  assert.equal(entry.metrics.likes, '6');
  assert.equal(entry.metrics.replies, '2');
  assert.equal(entry.timestamp, 20);
});

test('preserves legacy history and unions encounter types across older, concurrent, and batched writes', async () => {
  const indexedDB = new IDBFactory();
  const store = createHistoryStore(indexedDB);
  await store.write([post('1', 10, { text: 'Original' })], 'https://x.com');
  await Promise.all([
    store.write([post('1', 30, { interactions: ['feed', 'clicked'] })]),
    createHistoryStore(indexedDB).write([post('1', 20, { interactions: ['replies', 'clicked'] })])
  ]);
  const result = await store.write([
    post('1', 15, { interactions: ['post'] }),
    post('1', 5, { interactions: ['feed'] })
  ]);
  assert.equal(result.added, 0);
  const [entry] = await store.list();
  assert.deepEqual(new Set(entry.interactions), new Set(['feed', 'clicked', 'replies', 'post']));
  assert.equal(entry.timestamp, 30);
  assert.equal(entry.text, 'Original');
  await store.write([post('1', 40)]);
  assert.deepEqual(new Set((await store.list())[0].interactions), new Set(['feed', 'clicked', 'replies', 'post']));
  const added = await store.write([
    post('2', 50, { interactions: ['feed'] }),
    post('2', 60, { interactions: ['clicked'] })
  ]);
  assert.equal(added.added, 1);
  assert.deepEqual((await store.list())[0].interactions, ['feed', 'clicked']);
});
