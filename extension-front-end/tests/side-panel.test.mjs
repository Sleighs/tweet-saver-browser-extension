import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Simulate } from 'react-dom/test-utils';
import { createServer } from 'vite';

test('manifest keeps the popup and options page and registers the shared side panel', async () => {
  const manifest = JSON.parse(await readFile(new URL('../../extension/manifest.json', import.meta.url)));
  assert.equal(manifest.action.default_popup, 'dist/index.html?popup');
  assert.equal(manifest.options_page, 'dist/index.html');
  assert.equal(manifest.side_panel.default_path, 'dist/index.html?sidepanel');
  assert.ok(manifest.permissions.includes('sidePanel'));
});

test('opens the Chrome side panel, reports failures, and updates posts across views', async () => {
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'https://extension.invalid/?popup', pretendToBeVisual: true });
  const navigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
  globalThis.localStorage = dom.window.localStorage;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const listeners = new Set();
  const data = { local: { tweets: '[]' }, sync: { tweets: '[]' } };
  let failSync = false;
  const area = name => ({
    get: (keys, callback) => {
      if (callback) callback(data[name]);
      return Promise.resolve(data[name]);
    },
    set: async values => {
      if (name === 'sync' && failSync) throw new Error('sync failure');
      Object.assign(data[name], values);
      listeners.forEach(listener => listener(Object.fromEntries(Object.entries(values).map(([key, value]) => [key, { newValue: value }])), name));
    }
  });
  let openCalls = [];
  let failOpen = false;
  let closed = false;
  window.close = () => { closed = true; };
  globalThis.chrome = {
    runtime: { id: 'test', getURL: path => path },
    storage: {
      local: area('local'),
      sync: area('sync'),
      onChanged: {
        addListener: listener => listeners.add(listener),
        removeListener: listener => listeners.delete(listener)
      }
    },
    windows: { getCurrent: async () => ({ id: 42 }) },
    sidePanel: {
      open: options => {
        openCalls.push(options);
        return failOpen ? Promise.reject(new Error('unavailable')) : Promise.resolve();
      }
    },
    tabs: { create() {} }
  };
  const server = await createServer({
    configFile: fileURLToPath(new URL('../vite.config.js', import.meta.url)),
    server: { middlewareMode: true, hmr: false },
    optimizeDeps: { noDiscovery: true, include: [] },
    appType: 'custom'
  });
  let root;
  try {
    const { default: App } = await server.ssrLoadModule('/src/App.jsx');
    const { SettingsProvider } = await server.ssrLoadModule('/src/contexts/SettingsContext.jsx');
    const mount = async () => {
      root = createRoot(document.getElementById('root'));
      await act(async () => { root.render(React.createElement(SettingsProvider, null, React.createElement(App))); });
    };
    await mount();
    const button = () => Array.from(document.querySelectorAll('button')).find(item => item.textContent.includes('Open Side Panel'));
    assert.ok(button());
    assert.match(document.body.textContent, /Open in Tab/);
    failOpen = true;
    await act(async () => { button().click(); });
    assert.deepEqual(openCalls, [{ windowId: 42 }]);
    assert.match(document.querySelector('[role="alert"]').textContent, /Could not open the side panel/);
    assert.equal(closed, false);
    failOpen = false;
    await act(async () => { button().click(); });
    assert.equal(closed, true);
    assert.equal(document.querySelector('[role="alert"]'), null);
    delete chrome.sidePanel;
    await act(async () => { button().click(); });
    assert.match(document.querySelector('[role="alert"]').textContent, /unavailable/);

    await act(async () => { root.unmount(); });
    window.history.replaceState(null, '', '?sidepanel');
    await mount();
    assert.equal(button(), undefined);
    const search = document.querySelector('.search-input');
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(search, 'Alice');
    await act(async () => { Simulate.change(search); });
    data.local.tweets = JSON.stringify([{
      url: 'https://x.com/alice/status/1', username: 'Alice', handle: '@alice',
      text: 'Hello', savedAt: '2025-01-01', storageType: 'local'
    }]);
    await act(async () => {
      listeners.forEach(listener => listener({ tweets: { newValue: data.local.tweets } }, 'local'));
    });
    assert.equal(search.value, 'Alice');
    assert.match(document.querySelector('.tweets-container').textContent, /Hello/);
    data.sync.tweets = JSON.stringify([{
      url: 'https://x.com/i/status/1', statusId: '1', username: 'Alice', handle: '@alice',
      text: 'Hello', savedAt: '2025-01-01', storageType: 'sync'
    }]);
    const findButton = text => [...document.querySelectorAll('button')].find(item => item.textContent === text);
    await act(async () => { findButton('Select posts').click(); });
    await act(async () => { findButton('Select all visible').click(); });
    assert.match(document.querySelector('.selection-controls').textContent, /1 selected/);
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(search, 'no match');
    await act(async () => { Simulate.change(search); });
    assert.match(document.querySelector('.selection-controls').textContent, /1 hidden/);
    window.confirm = () => false;
    await act(async () => { findButton('Remove selected').click(); });
    assert.equal(JSON.parse(data.local.tweets).length, 1);
    window.confirm = () => true;
    failSync = true;
    const originalError = console.error;
    console.error = () => {};
    try { await act(async () => { findButton('Remove selected').click(); }); } finally { console.error = originalError; }
    assert.match(document.querySelector('.selection-controls [role="alert"]').textContent, /0 removed; 1 failed/);
    assert.equal(JSON.parse(data.sync.tweets).length, 1);
    failSync = false;
    await act(async () => { findButton('Remove selected').click(); });
    assert.equal(JSON.parse(data.local.tweets).length, 0);
    assert.equal(JSON.parse(data.sync.tweets).length, 0);
    assert.deepEqual(data.local.removedSavedPosts, ['1']);
    assert.match(document.querySelector('.selection-controls').textContent, /1 removed/);
  } finally {
    if (root) await act(async () => { root.unmount(); });
    await server.close();
    dom.window.close();
    delete globalThis.window;
    delete globalThis.document;
    if (navigatorDescriptor) Object.defineProperty(globalThis, 'navigator', navigatorDescriptor);
    else delete globalThis.navigator;
    delete globalThis.localStorage;
    delete globalThis.chrome;
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  }
});
