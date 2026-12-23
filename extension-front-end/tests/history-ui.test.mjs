import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { fileURLToPath } from 'node:url';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Simulate } from 'react-dom/test-utils';
import { createServer } from 'vite';

test('search combines media and viewing dates, retains thread context, and resets independently of reply settings', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'https://extension.invalid/', pretendToBeVisual: true });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const day = (date, hour = 12) => new Date(2025, 0, date, hour).getTime();
  const posts = [
    { statusId: '1', timestamp: day(1), username: 'Parent', text: 'Parent text' },
    { statusId: '2', timestamp: day(2), username: 'Middle', text: 'Middle text', isReply: true, threadId: '1' },
    { statusId: '3', timestamp: day(3, 23), username: 'Alice', handle: '@Needle', textPreview: 'Legacy reply', isReply: true, threadId: '2', mediaItems: [{ type: 'video' }] },
    { statusId: '4', timestamp: day(4, 0), username: 'Alice', handle: '@needle', text: 'Other reply', isReply: true, threadId: '1', mediaItems: [{ type: 'video' }] },
    { statusId: '5', timestamp: day(3), username: 'Alice', text: 'A photo', mediaItems: [{ type: 'image' }] },
    { statusId: '6', timestamp: day(3), username: 'Orphan', text: 'Legacy reply', isReply: true, threadId: '99', mediaItems: [{ type: 'video' }] }
  ];
  const storage = {};
  globalThis.chrome = {
    runtime: {
      onMessage: { addListener() {}, removeListener() {} },
      sendMessage: async () => ({ ok: true, result: posts })
    },
    storage: {
      local: { get: async () => ({ ...storage }), set: async values => Object.assign(storage, values) },
      onChanged: { addListener() {}, removeListener() {} }
    }
  };
  const server = await createServer({
    configFile: fileURLToPath(new URL('../vite.config.js', import.meta.url)),
    server: { middlewareMode: true },
    optimizeDeps: { noDiscovery: true, include: [] },
    appType: 'custom'
  });
  let root;
  try {
    const { default: History } = await server.ssrLoadModule('/src/components/ViewedHistory/ViewedHistory.jsx');
    root = createRoot(document.getElementById('root'));
    await act(async () => { root.render(React.createElement(History)); });
    const toggle = document.querySelector('.viewed-history-search-toggle');
    const section = document.getElementById(toggle.getAttribute('aria-controls'));
    assert.equal(toggle.getAttribute('aria-expanded'), 'false');
    assert.equal(section.hidden, true);
    await act(async () => { toggle.click(); });
    assert.equal(toggle.getAttribute('aria-expanded'), 'true');
    const search = section.querySelector('input[type="search"]');
    const media = section.querySelector('select');
    const [from, to] = section.querySelectorAll('input[type="date"]');
    const setInput = async (input, value) => {
      const prototype = input.tagName === 'SELECT' ? window.HTMLSelectElement.prototype : window.HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(prototype, 'value').set.call(input, value);
      await act(async () => { Simulate.change(input); });
    };
    await setInput(search, '@NEEDLE');
    await setInput(media, 'video');
    await setInput(from, '2025-01-03');
    await setInput(to, '2025-01-03');
    assert.match(document.querySelector('.viewed-history-count').textContent, /Showing 3 of 6 posts.*1 matching post/);
    assert.match(document.querySelector('.viewed-history-list').textContent, /Parent.*Middle.*Legacy reply/s);
    assert.equal(document.querySelectorAll('.viewed-history-context').length, 2);
    assert.doesNotMatch(document.querySelector('.viewed-history-list').textContent, /Other reply|A photo/);
    await act(async () => { toggle.click(); });
    assert.equal(section.hidden, true);
    assert.match(document.querySelector('.viewed-history-count').textContent, /1 matching post/);
    await act(async () => { toggle.click(); });
    assert.equal(search.value, '@NEEDLE');
    await setInput(search, 'legacy reply');
    assert.match(document.querySelector('.viewed-history-count').textContent, /2 matching posts/);
    assert.match(document.querySelector('.viewed-history-list').textContent, /Post not in history/);
    await act(async () => { document.querySelector('.viewed-history-settings input[type="checkbox"]').click(); });
    assert.equal(storage.viewedHistoryIgnoreReplies, true);
    assert.match(document.querySelector('.viewed-history-empty').textContent, /No posts match/);
    assert.match(document.querySelector('.viewed-history-count').textContent, /0 matching posts/);
    await act(async () => { section.querySelector('button').click(); });
    assert.equal(search.value, '');
    assert.equal(media.value, 'all');
    assert.equal(from.value, '');
    assert.equal(to.value, '');
    assert.equal(document.querySelector('.viewed-history-settings input[type="checkbox"]').checked, true);
    assert.match(document.querySelector('.viewed-history-count').textContent, /2 matching posts/);
    await setInput(media, 'image');
    assert.match(document.querySelector('.viewed-history-count').textContent, /1 matching post/);
    assert.match(document.querySelector('.viewed-history-list').textContent, /A photo/);
    await setInput(media, 'none');
    assert.match(document.querySelector('.viewed-history-count').textContent, /1 matching post/);
    assert.match(document.querySelector('.viewed-history-list').textContent, /Parent text/);
    await setInput(media, 'all');
    await setInput(search, 'ALICE');
    assert.match(document.querySelector('.viewed-history-count').textContent, /1 matching post/);
    await setInput(search, 'nothing matches');
    assert.match(document.querySelector('.viewed-history-empty').textContent, /No posts match/);
    assert.doesNotMatch(document.querySelector('.viewed-history-empty').textContent, /No viewed posts yet/);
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

test('reply filter persists without deleting history and clear removes all posts', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'https://extension.invalid/', pretendToBeVisual: true });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  let confirmed = false;
  window.confirm = () => confirmed;
  const storage = { 'xpostsaver-scrollcount': 1829 };
  let failList = false;
  const listeners = new Set();
  let posts = [
    {
      statusId: '1', timestamp: 100, username: 'Normal', handle: '@normal', isReply: null,
      profileImageUrl: 'https://pbs.twimg.com/profile_images/avatar.jpg',
      text: 'Complete post text', textPreview: 'Old preview',
      mediaItems: [{ type: 'image', url: 'https://pbs.twimg.com/media/photo.jpg', alt: 'Photo description' }],
      metrics: { likes: '1.2K' }, interactions: ['feed', 'clicked']
    },
    { statusId: '2', timestamp: 90, username: 'Reply', textPreview: 'Legacy preview', isReply: true, threadId: '1' }
  ];
  globalThis.chrome = {
    runtime: {
      onMessage: {
        addListener: listener => listeners.add(listener),
        removeListener: listener => listeners.delete(listener)
      },
      sendMessage: async ({ method }) => {
        if (method === 'historyList') return failList ? { ok: false, error: 'Storage error' } : { ok: true, result: posts };
        if (method === 'historyClear') { posts = []; return { ok: true }; }
        throw new Error(`Unexpected method ${method}`);
      }
    },
    storage: {
      local: {
        get: async () => ({ ...storage }),
        set: async values => Object.assign(storage, values)
      },
      onChanged: { addListener() {}, removeListener() {} }
    }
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
    assert.ok(Array.from(document.querySelectorAll('label')).some(label => label.textContent.includes('Hide replies')));
    assert.equal(document.querySelector('.viewed-history-paused').textContent, '');
    assert.match(document.body.textContent, /Normal/);
    assert.match(document.querySelector('.tweet-card').textContent, /@normal/);
    assert.match(document.querySelector('.tweet-card').textContent, /Complete post text/);
    assert.match(document.querySelector('.viewed-history-interactions').textContent, /Viewed in home feed, Post link clicked/);
    assert.equal(document.querySelector('.tweet-profile-image').getAttribute('src'), posts[0].profileImageUrl);
    assert.equal(document.querySelector('.tweet-media-item img').getAttribute('src'), posts[0].mediaItems[0].url);
    assert.equal(document.querySelector('.tweet-media-item img').alt, 'Photo description');
    assert.equal(document.querySelector('.tweet-action-button').getAttribute('href'), 'https://x.com/i/status/1');
    assert.match(document.querySelector('.tweet-metrics').textContent, /1\.2K/);
    assert.equal(document.querySelector('.tweet-metrics [title="Replies"]'), null);
    assert.equal(document.querySelector('.delete-button'), null);
    assert.match(document.querySelector('.viewed-history-count').textContent, /Showing 1 of 2 posts/);
    assert.doesNotMatch(document.querySelector('.viewed-history-list').textContent, /Reply/);
    const expand = document.querySelector('.viewed-history-replies-toggle');
    assert.equal(expand.getAttribute('aria-expanded'), 'false');
    await act(async () => { expand.click(); });
    assert.equal(expand.getAttribute('aria-expanded'), 'true');
    assert.match(document.querySelector('.viewed-history-replies').textContent, /Reply/);
    assert.match(document.querySelector('.viewed-history-replies').textContent, /Legacy preview/);
    assert.match(document.querySelector('.viewed-history-replies .viewed-history-interactions').textContent, /Encountered: Unknown/);
    assert.ok(document.querySelector('.viewed-history-replies .tweet-profile-placeholder'));
    assert.equal(document.querySelector('.viewed-history-replies .tweet-metrics'), null);
    assert.match(document.querySelector('.viewed-history-count').textContent, /Showing 2 of 2 posts/);
    assert.doesNotMatch(document.body.textContent, /1,829/);
    await act(async () => { document.querySelector('input[type="checkbox"]').click(); });
    assert.equal(storage.viewedHistoryIgnoreReplies, true);
    assert.doesNotMatch(document.querySelector('.viewed-history-list').textContent, /Reply/);
    assert.match(document.querySelector('.viewed-history-count').textContent, /Showing 1 of 2 posts/);
    assert.equal(document.querySelector('.viewed-history-replies-toggle'), null);
    assert.equal(posts.length, 2);
    await act(async () => { document.querySelector('.tweet-profile-image').dispatchEvent(new window.Event('error')); });
    assert.ok(document.querySelector('.tweet-profile-placeholder'));
    await act(async () => { root.unmount(); });
    root = createRoot(document.getElementById('root'));
    await act(async () => { root.render(React.createElement(History)); });
    assert.equal(document.querySelector('input[type="checkbox"]').checked, true);
    let checkboxes = document.querySelectorAll('input[type="checkbox"]');
    await act(async () => { checkboxes[2].click(); });
    assert.equal(storage.viewedHistoryRepliesPaused, true);
    assert.equal(document.querySelector('.viewed-history-paused').textContent, 'Reply collection paused');
    await act(async () => { checkboxes[1].click(); });
    assert.equal(storage.viewedHistoryPaused, true);
    assert.equal(document.querySelector('.viewed-history-paused').textContent, 'Collection paused');
    assert.equal(checkboxes[2].disabled, true);
    await act(async () => { root.unmount(); });
    root = createRoot(document.getElementById('root'));
    await act(async () => { root.render(React.createElement(History)); });
    checkboxes = document.querySelectorAll('input[type="checkbox"]');
    assert.equal(checkboxes[1].checked, true);
    assert.equal(checkboxes[2].checked, true);
    assert.equal(checkboxes[2].disabled, true);
    await act(async () => { checkboxes[1].click(); });
    assert.equal(storage.viewedHistoryPaused, false);
    assert.equal(checkboxes[2].checked, true);
    assert.equal(document.querySelector('.viewed-history-paused').textContent, 'Reply collection paused');
    await act(async () => { Array.from(document.querySelectorAll('button')).find(button => button.textContent === 'Clear history').click(); });
    assert.equal(posts.length, 2);
    confirmed = true;
    await act(async () => { Array.from(document.querySelectorAll('button')).find(button => button.textContent === 'Clear history').click(); });
    assert.equal(posts.length, 0);
    assert.match(document.body.textContent, /No viewed posts yet/);
    assert.match(document.body.textContent, /Showing 0 of 0 posts/);
    assert.equal(storage['xpostsaver-scrollcount'], 1829);
    posts = [{ statusId: '3', timestamp: 110, username: 'New post', isReply: null }];
    await act(async () => {
      for (const listener of listeners) listener({ method: 'historyChanged' });
      await new Promise(resolve => setTimeout(resolve, 200));
    });
    assert.match(document.querySelector('.viewed-history-list').textContent, /New post/);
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
    const { default: TweetCard } = await server.ssrLoadModule('/src/components/TweetCard/TweetCard.jsx');
    let opened;
    let deleted;
    window.open = (...args) => { opened = args; };
    chrome.tabs = { query: async () => [] };
    root = createRoot(document.getElementById('root'));
    await act(async () => {
      root.render(React.createElement(TweetCard, {
        tweet: { username: 'Saved', handle: '@saved', url: 'https://x.com/saved/status/3', storageType: 'local', replies: '4', likes: '5' },
        onDelete: tweet => { deleted = tweet.url; }
      }));
    });
    assert.match(document.querySelector('.tweet-metrics').textContent, /4/);
    await act(async () => { document.querySelector('.tweet-action-button').click(); });
    assert.deepEqual(opened, ['https://x.com/saved/status/3', '_blank']);
    await act(async () => { document.querySelector('.delete-button').click(); });
    assert.equal(deleted, 'https://x.com/saved/status/3');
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
