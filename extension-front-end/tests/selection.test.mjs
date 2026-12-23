import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { fileURLToPath } from 'node:url';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Simulate } from 'react-dom/test-utils';
import { createServer } from 'vite';

test('history selection respects visible replies, filters, confirmation, and partial failures', async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: 'https://extension.invalid/', pretendToBeVisual: true });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  let posts = [
    { statusId: '1', timestamp: 30, username: 'Parent', text: 'parent' },
    { statusId: '2', timestamp: 20, username: 'Reply', text: 'needle', isReply: true, threadId: '1' },
    { statusId: '3', timestamp: 10, username: 'Other', text: 'other' }
  ];
  const saved = { statusId: '1', url: 'https://x.com/parent/status/1' };
  const local = { tweets: JSON.stringify([saved]), tweetUrls: JSON.stringify([saved.url]) };
  const sync = { tweets: '[]' };
  let confirmed = false;
  window.confirm = () => confirmed;
  globalThis.chrome = {
    runtime: {
      onMessage: { addListener() {}, removeListener() {} },
      sendMessage: async ({ method, statusId }) => {
        if (method === 'historyList') return { ok: true, result: posts };
        if (method === 'historyRemove') {
          if (statusId === '2') return { ok: false, error: 'failed' };
          posts = posts.filter(post => post.statusId !== statusId);
          return { ok: true };
        }
        throw new Error(method);
      }
    },
    storage: {
      local: { get: async () => ({ ...local }), set: async value => Object.assign(local, value) },
      sync: { get: async () => ({ ...sync }) },
      onChanged: { addListener() {}, removeListener() {} }
    }
  };
  const server = await createServer({ configFile: fileURLToPath(new URL('../vite.config.js', import.meta.url)), server: { middlewareMode: true, hmr: false }, optimizeDeps: { noDiscovery: true, include: [] }, appType: 'custom' });
  let root;
  const button = text => [...document.querySelectorAll('button')].find(item => item.textContent === text);
  try {
    const { default: History } = await server.ssrLoadModule('/src/components/ViewedHistory/ViewedHistory.jsx');
    root = createRoot(document.getElementById('root'));
    await act(async () => { root.render(React.createElement(History)); });
    await act(async () => { button('Select posts').click(); });
    const firstCheckbox = document.querySelector('.tweet-selection input');
    await act(async () => { firstCheckbox.click(); });
    assert.match(document.querySelector('.selection-controls').textContent, /1 selected/);
    await act(async () => { firstCheckbox.click(); });
    await act(async () => { button('Select all visible').click(); });
    assert.match(document.querySelector('.selection-controls').textContent, /2 selected/);
    await act(async () => { button('Show 1 reply').click(); });
    await act(async () => { button('Select all visible').click(); });
    assert.match(document.querySelector('.selection-controls').textContent, /3 selected/);
    await act(async () => { document.querySelector('.viewed-history-search-toggle').click(); });
    const search = document.querySelector('input[type="search"]');
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(search, 'needle');
    await act(async () => { Simulate.change(search); });
    assert.match(document.querySelector('.selection-controls').textContent, /3 selected \(1 hidden/);
    await act(async () => { button('Remove selected').click(); });
    assert.equal(posts.length, 3);
    confirmed = true;
    const error = console.error;
    console.error = () => {};
    try { await act(async () => { button('Remove selected').click(); }); } finally { console.error = error; }
    assert.deepEqual(posts.map(post => post.statusId), ['2']);
    assert.deepEqual(JSON.parse(local.tweets), [saved]);
    assert.match(document.querySelector('.selection-controls [role="alert"]').textContent, /2 removed; 1 failed/);
    await act(async () => { button('Bookmark selected').click(); });
    assert.equal(JSON.parse(local.tweets)[1].statusId, '2');
    assert.equal(JSON.parse(local.tweetUrls)[1], 'https://x.com/i/status/2');
    assert.match(document.querySelector('.selection-controls').textContent, /1 bookmarked/);
    await act(async () => { button('Cancel selection').click(); });
    assert.ok(button('Select posts'));
  } finally {
    if (root) await act(async () => { root.unmount(); });
    await server.close();
    dom.window.close();
    delete globalThis.window;
    delete globalThis.document;
    delete globalThis.chrome;
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  }
});

test('bookmarking recognizes existing saved posts by status ID', async () => {
  const { bookmarkPost } = await import('../src/components/Selection/bookmark.js');
  const local = { tweets: JSON.stringify([{ url: 'https://x.com/alice/status/1' }]), tweetUrls: '[]' };
  let writes = 0;
  globalThis.chrome = { storage: {
    local: { get: async () => local, set: async () => { writes++; } },
    sync: { get: async () => ({ tweets: '[]' }) }
  } };
  try {
    await bookmarkPost({ statusId: '1', url: 'https://x.com/i/status/1' });
    assert.equal(writes, 0);
    await assert.rejects(bookmarkPost({}), /status ID/);
  } finally { delete globalThis.chrome; }
});
