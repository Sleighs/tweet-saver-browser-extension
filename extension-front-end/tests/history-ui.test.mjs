import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { fileURLToPath } from 'node:url';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { createServer } from 'vite';

test('reply filter persists without deleting history and clear removes all posts', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'https://extension.invalid/', pretendToBeVisual: true });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  window.confirm = () => true;
  const storage = {};
  let failList = false;
  let posts = [
    { statusId: '1', timestamp: 100, username: 'Normal', isReply: null },
    { statusId: '2', timestamp: 90, username: 'Reply', isReply: true }
  ];
  globalThis.chrome = {
    runtime: { sendMessage: async ({ method }) => {
      if (method === 'historyList') return failList ? { ok: false, error: 'Storage error' } : { ok: true, result: posts };
      if (method === 'historyClear') { posts = []; return { ok: true }; }
      throw new Error(`Unexpected method ${method}`);
    } },
    storage: { local: {
      get: async () => ({ ...storage }),
      set: async values => Object.assign(storage, values)
    } }
  };
  const server = await createServer({
    configFile: fileURLToPath(new URL('../vite.config.js', import.meta.url)),
    server: { middlewareMode: true },
    optimizeDeps: { noDiscovery: true, include: [] },
    appType: 'custom'
  });
  try {
    const { default: History } = await server.ssrLoadModule('/src/components/ViewedHistory/ViewedHistory.jsx');
    let root = createRoot(document.getElementById('root'));
    await act(async () => { root.render(React.createElement(History)); });
    assert.match(document.body.textContent, /Normal/);
    assert.match(document.body.textContent, /Reply/);
    await act(async () => { document.querySelector('input[type="checkbox"]').click(); });
    assert.equal(storage.viewedHistoryIgnoreReplies, true);
    assert.doesNotMatch(document.querySelector('.viewed-history-list').textContent, /Reply/);
    assert.equal(posts.length, 2);
    await act(async () => { root.unmount(); });
    root = createRoot(document.getElementById('root'));
    await act(async () => { root.render(React.createElement(History)); });
    assert.equal(document.querySelector('input[type="checkbox"]').checked, true);
    await act(async () => { Array.from(document.querySelectorAll('button')).find(button => button.textContent === 'Clear history').click(); });
    assert.equal(posts.length, 0);
    assert.match(document.body.textContent, /No viewed posts yet/);
    failList = true;
    const logError = console.error;
    const errors = [];
    console.error = (...args) => errors.push(args);
    try {
      await act(async () => { Array.from(document.querySelectorAll('button')).find(button => button.textContent === 'Refresh').click(); });
    } finally {
      console.error = logError;
    }
    assert.equal(errors.length, 1);
    assert.match(document.querySelector('[role="alert"]').textContent, /Could not load view history/);
    failList = false;
    await act(async () => { Array.from(document.querySelectorAll('button')).find(button => button.textContent === 'Refresh').click(); });
    assert.equal(document.querySelector('[role="alert"]'), null);
    await act(async () => { root.unmount(); });
  } finally {
    await server.close();
    dom.window.close();
    delete globalThis.window;
    delete globalThis.document;
    delete globalThis.chrome;
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  }
});
