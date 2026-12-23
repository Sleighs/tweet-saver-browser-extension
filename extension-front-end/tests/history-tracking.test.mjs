import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';

const source = await readFile(new URL('../../extension/scripts/viewedHistoryTracking.js', import.meta.url), 'utf8');

function setup() {
  const dom = new JSDOM('<!doctype html><main></main>', { url: 'https://x.com/home', runScripts: 'outside-only', pretendToBeVisual: true });
  dom.window.eval(source);
  return dom;
}

function article(id, extra = '') {
  return `<article data-testid="tweet"><div data-testid="User-Name">Author</div>${extra}
    <a href="/author/status/${id}"><time>now</time></a>
    <div data-testid="tweetText">Hello</div><button data-testid="reply">Reply</button></article>`;
}

test('requires a post permalink and only marks explicit reply context, not the reply button', () => {
  const { window } = setup();
  window.document.querySelector('main').innerHTML = article('1') + article('2', '<div><span>Replying to</span> <a>@someone</a></div>');
  const [ordinary, reply] = window.document.querySelectorAll('article');
  assert.equal(window.ViewedHistoryTracking.extractPost(ordinary).isReply, null);
  assert.equal(window.ViewedHistoryTracking.extractPost(reply).isReply, true);
  ordinary.querySelector('[data-testid="User-Name"]').innerHTML = '<span>Replying to</span>';
  assert.equal(window.ViewedHistoryTracking.extractPost(ordinary).isReply, null);
  ordinary.querySelector('time').remove();
  assert.equal(window.ViewedHistoryTracking.extractPost(ordinary), null);
  ordinary.querySelector('[data-testid="User-Name"]').innerHTML = '<a href="/author/status/1">Author</a>';
  assert.equal(window.ViewedHistoryTracking.extractPost(ordinary).statusId, '1');
});

test('captures author, full text and media belonging to the viewed post', () => {
  const { window } = setup();
  const fullText = 'A'.repeat(150);
  window.document.querySelector('main').innerHTML = `<article data-testid="tweet">
    <img src="https://pbs.twimg.com/profile_images/avatar.jpg" />
    <div data-testid="User-Name">Author @author</div>
    <a href="/author/status/1"><time datetime="2026-01-01T12:00:00Z">now</time></a>
    <div data-testid="tweetText">${fullText}</div>
    <a href="/author/status/1/photo/1"><div data-testid="tweetPhoto"><img src="https://pbs.twimg.com/media/photo.jpg" alt="Photo" /></div></a>
    <button data-testid="reply">12</button><button data-testid="like">1.2K</button>
    <a href="/other/status/2/photo/1"><div data-testid="tweetPhoto"><img src="https://pbs.twimg.com/media/quoted.jpg" /></div></a>
    <div data-testid="quoteTweet"><div data-testid="tweetPhoto"><img src="https://pbs.twimg.com/media/quoted2.jpg" /></div></div>
    </article>`;
  const post = window.ViewedHistoryTracking.extractPost(window.document.querySelector('article'));
  assert.equal(post.profileImageUrl, 'https://pbs.twimg.com/profile_images/avatar.jpg');
  assert.equal(post.handle, '@author');
  assert.equal(post.time, '2026-01-01T12:00:00Z');
  assert.equal(post.text, fullText);
  assert.equal(post.metrics.replies, '12');
  assert.equal(post.metrics.likes, '1.2K');
  assert.equal(post.metrics.retweets, '');
  assert.deepEqual(Array.from(post.mediaItems, item => ({ ...item })), [
    { type: 'image', url: 'https://pbs.twimg.com/media/photo.jpg', alt: 'Photo' }
  ]);
  window.close();
});

test('updates visible history when lazy-loaded images arrive', async () => {
  const { window } = setup();
  window.document.querySelector('main').innerHTML = `<article data-testid="tweet">
    <div data-testid="User-Name">Author</div><a href="/author/status/1"><time>now</time></a>
    <div data-testid="tweetPhoto"><img /></div></article>`;
  let observer;
  class Observer {
    constructor(callback) { observer = this; this.callback = callback; }
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  const seen = [];
  const stop = window.ViewedHistoryTracking.start({
    document: window.document, IntersectionObserver: Observer, MutationObserver: window.MutationObserver,
    onView: post => seen.push(post)
  });
  const post = window.document.querySelector('article');
  observer.callback([{ target: post, isIntersecting: true, intersectionRect: { width: 10, height: 10 } }]);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].mediaItems.length, 0);
  post.querySelector('img').src = 'https://pbs.twimg.com/media/photo.jpg';
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(seen.length, 2);
  assert.equal(seen[1].mediaItems[0].url, 'https://pbs.twimg.com/media/photo.jpg');
  stop();
  window.close();
});

test('tracks only visible posts, including dynamic and repeated views, and retries missing metadata', async () => {
  const { window } = setup();
  const main = window.document.querySelector('main');
  main.innerHTML = article('1') + article('2');
  let visibility = 'hidden';
  Object.defineProperty(window.document, 'visibilityState', { get: () => visibility });
  let intersection;
  class Observer {
    constructor(callback) { intersection = this; this.callback = callback; this.targets = new Set(); }
    observe(target) { this.targets.add(target); }
    unobserve(target) { this.targets.delete(target); }
    disconnect() {}
    emit(target, visible) {
      this.callback([{ target, isIntersecting: visible, intersectionRect: { width: visible ? 10 : 0, height: visible ? 10 : 0 } }]);
    }
  }
  const seen = [];
  const stop = window.ViewedHistoryTracking.start({
    document: window.document, IntersectionObserver: Observer, MutationObserver: window.MutationObserver,
    onView: post => seen.push(post.statusId)
  });
  const [first, second] = main.querySelectorAll('article');
  intersection.emit(first, true);
  assert.deepEqual(seen, []);
  visibility = 'visible';
  window.document.dispatchEvent(new window.Event('visibilitychange'));
  assert.deepEqual(seen, ['1']);
  intersection.emit(first, false);
  intersection.emit(first, true);
  assert.deepEqual(seen, ['1', '1']);
  second.querySelector('time').remove();
  intersection.emit(second, true);
  assert.deepEqual(seen, ['1', '1']);
  second.querySelector('a').innerHTML = '<time>now</time>';
  main.insertAdjacentHTML('beforeend', article('3'));
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(seen, ['1', '1', '2']);
  const third = main.lastElementChild;
  assert.ok(intersection.targets.has(third));
  intersection.emit(third, true);
  assert.deepEqual(seen, ['1', '1', '2', '3']);
  third.querySelector('a').href = '/author/status/4';
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(seen, ['1', '1', '2', '3', '4']);
  stop();
  window.close();
});

test('associates only conversation replies after the focal post, not ancestors or recommendations', () => {
  const { window } = setup();
  window.history.pushState({}, '', '/author/status/2');
  window.document.querySelector('main').innerHTML = `<section role="region">
    ${article('1')}${article('2')}${article('3')}
    <h2>Discover more</h2>${article('4')}
    </section><section role="region">${article('5')}</section>`;
  const [ancestor, focal, reply, suggestion, other] = window.document.querySelectorAll('article');
  assert.equal(window.ViewedHistoryTracking.extractPost(ancestor).threadId, undefined);
  assert.equal(window.ViewedHistoryTracking.extractPost(focal).isReply, null);
  assert.equal(window.ViewedHistoryTracking.extractPost(reply).threadId, '2');
  assert.equal(window.ViewedHistoryTracking.extractPost(reply).isReply, true);
  assert.equal(window.ViewedHistoryTracking.extractPost(suggestion).threadId, undefined);
  assert.equal(window.ViewedHistoryTracking.extractPost(other).threadId, undefined);
  window.history.pushState({}, '', '/home');
  assert.equal(window.ViewedHistoryTracking.extractPost(reply).threadId, undefined);
  window.close();
});

test('does not save off-screen replies merely because they are in a conversation', () => {
  const { window } = setup();
  window.history.pushState({}, '', '/author/status/1');
  window.document.querySelector('main').innerHTML = `<section role="region">${article('1')}${article('2')}${article('3')}</section>`;
  let observer;
  class Observer {
    constructor(callback) { observer = this; this.callback = callback; }
    observe() {}
    unobserve() {}
    disconnect() {}
    emit(target, visible) {
      this.callback([{ target, isIntersecting: visible, intersectionRect: { width: visible ? 10 : 0, height: visible ? 10 : 0 } }]);
    }
  }
  const seen = [];
  const stop = window.ViewedHistoryTracking.start({
    document: window.document, IntersectionObserver: Observer, MutationObserver: window.MutationObserver,
    onView: post => seen.push(post)
  });
  const [focal, firstReply, offscreenReply] = window.document.querySelectorAll('article');
  observer.emit(focal, true);
  observer.emit(firstReply, true);
  observer.emit(offscreenReply, false);
  assert.deepEqual(seen.map(post => post.statusId), ['1', '2']);
  assert.equal(seen[1].threadId, '1');
  stop();
  window.close();
});

test('updates visible replies if the focal post loads after them', async () => {
  const { window } = setup();
  window.history.pushState({}, '', '/author/status/1');
  window.document.querySelector('main').innerHTML = `<section role="region">${article('2')}</section>`;
  let observer;
  class Observer {
    constructor(callback) { observer = this; this.callback = callback; }
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  const seen = [];
  const stop = window.ViewedHistoryTracking.start({
    document: window.document, IntersectionObserver: Observer, MutationObserver: window.MutationObserver,
    onView: post => seen.push(post)
  });
  const reply = window.document.querySelector('article');
  observer.callback([{ target: reply, isIntersecting: true, intersectionRect: { width: 10, height: 10 } }]);
  assert.equal(seen[0].threadId, undefined);
  assert.equal(seen[0].interactions.length, 0);
  window.document.querySelector('[role="region"]').insertAdjacentHTML('afterbegin', article('1'));
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(seen.at(-1).threadId, '1');
  assert.equal(seen.at(-1).interactions[0], 'replies');
  stop();
  window.close();
});

test('records visibility context separately from actual post-link activation', () => {
  const { window } = setup();
  const doc = window.document;
  doc.querySelector('main').innerHTML = article('1') + article('2', '<span>Replying to</span>');
  let visibility = 'visible';
  Object.defineProperty(doc, 'visibilityState', { get: () => visibility });
  const handlers = new Map();
  const add = doc.addEventListener.bind(doc);
  const remove = doc.removeEventListener.bind(doc);
  doc.addEventListener = (type, handler, options) => {
    if (type === 'click' || type === 'auxclick') handlers.set(type, handler);
    add(type, handler, options);
  };
  doc.removeEventListener = (type, handler, options) => {
    if (handlers.get(type) === handler) handlers.delete(type);
    remove(type, handler, options);
  };
  let observer;
  class Observer {
    constructor(callback) { observer = this; this.callback = callback; }
    observe() {}
    unobserve() {}
    disconnect() {}
    emit(target) {
      this.callback([{ target, isIntersecting: true, intersectionRect: { width: 10, height: 10 } }]);
    }
  }
  const seen = [];
  const start = repliesPaused => window.ViewedHistoryTracking.start({
    document: doc, IntersectionObserver: Observer, MutationObserver: window.MutationObserver,
    repliesPaused, onView: post => seen.push(post)
  });
  let stop = start(false);
  const [first, reply] = doc.querySelectorAll('article');
  observer.emit(first);
  assert.deepEqual(Array.from(seen[0].interactions), ['feed']);
  const activate = (target, type = 'click', button = 0, isTrusted = true) =>
    handlers.get(type)({ target, type, button, isTrusted });
  activate(first.querySelector('button'));
  activate(first.querySelector('time'), 'click', 0, false);
  activate(first.querySelector('time'), 'click', 2);
  assert.equal(seen.length, 1);
  visibility = 'hidden';
  activate(first.querySelector('time'));
  assert.equal(seen.length, 1);
  visibility = 'visible';
  activate(first.querySelector('time'));
  activate(first.querySelector('time'), 'auxclick', 1);
  assert.deepEqual(seen.slice(1).map(post => Array.from(post.interactions)), [['clicked'], ['clicked']]);
  stop();
  assert.equal(handlers.size, 0);
  stop = start(true);
  activate(reply.querySelector('time'));
  assert.equal(seen.length, 3);
  stop();
  assert.equal(handlers.size, 0);
  window.close();
});

test('identifies focal posts and replies but leaves uncertain contexts unknown', () => {
  const { window } = setup();
  window.history.pushState({}, '', '/author/status/1');
  window.document.querySelector('main').innerHTML = `<section role="region">
    ${article('1')}${article('2')}<h2>Discover more</h2>${article('3')}
    </section>`;
  let observer;
  class Observer {
    constructor(callback) { observer = this; this.callback = callback; }
    observe() {}
    unobserve() {}
    disconnect() {}
    emit(target) { this.callback([{ target, isIntersecting: true, intersectionRect: { width: 10, height: 10 } }]); }
  }
  const seen = [];
  const stop = window.ViewedHistoryTracking.start({
    document: window.document, IntersectionObserver: Observer, MutationObserver: window.MutationObserver,
    onView: post => seen.push(post)
  });
  window.document.querySelectorAll('article').forEach(post => observer.emit(post));
  assert.deepEqual(seen.map(post => Array.from(post.interactions)), [['post'], ['replies'], []]);
  window.history.pushState({}, '', '/search?q=test');
  observer.emit(window.document.querySelector('article'));
  assert.deepEqual(Array.from(seen.at(-1).interactions), []);
  stop();
  window.close();
});

test('pausing history disconnects observers, and pausing replies skips them across tabs', async () => {
  const doms = [setup(), setup()];
  const values = {};
  const listeners = new Set();
  const storage = {
    local: { get: async () => ({ ...values }) },
    onChanged: {
      addListener: listener => listeners.add(listener),
      removeListener: listener => listeners.delete(listener)
    }
  };
  const set = changes => {
    Object.assign(values, changes);
    const event = Object.fromEntries(Object.entries(changes).map(([key, value]) => [key, { newValue: value }]));
    for (const listener of listeners) listener(event, 'local');
  };
  const observers = [];
  class Observer {
    constructor(callback) { this.callback = callback; this.disconnected = false; observers.push(this); }
    observe() {}
    unobserve() {}
    disconnect() { this.disconnected = true; }
    emit(target) {
      if (!this.disconnected) this.callback([{ target, isIntersecting: true, intersectionRect: { width: 10, height: 10 } }]);
    }
  }
  const seen = [];
  const stops = [];
  for (const [index, dom] of doms.entries()) {
    dom.window.document.querySelector('main').innerHTML = article('1') + article('2', '<span>Replying to</span>');
    stops.push(await dom.window.ViewedHistoryTracking.startManaged({
      storage, document: dom.window.document, IntersectionObserver: Observer, MutationObserver: dom.window.MutationObserver,
      onView: post => seen.push(`${index}:${post.statusId}`)
    }));
  }
  set({ viewedHistoryRepliesPaused: true });
  assert.ok(observers[0].disconnected && observers[1].disconnected);
  for (const [index, dom] of doms.entries()) {
    const [regular, reply] = dom.window.document.querySelectorAll('article');
    observers[index + 2].emit(regular);
    observers[index + 2].emit(reply);
  }
  assert.deepEqual(seen, ['0:1', '1:1']);
  set({ viewedHistoryPaused: true });
  assert.ok(observers[2].disconnected && observers[3].disconnected);
  set({ viewedHistoryRepliesPaused: false });
  assert.equal(observers.length, 4);
  set({ viewedHistoryPaused: false });
  observers[4].emit(doms[0].window.document.querySelectorAll('article')[1]);
  assert.deepEqual(seen, ['0:1', '1:1', '0:2']);
  stops.forEach(stop => stop());
  assert.equal(listeners.size, 0);
  doms.forEach(dom => dom.window.close());
});

test('a saved history pause prevents startup work until resumed', async () => {
  const { window } = setup();
  let listener;
  let started = 0;
  let observers = 0;
  const storage = {
    local: { get: async () => ({ viewedHistoryPaused: true }) },
    onChanged: { addListener: value => { listener = value; }, removeListener() {} }
  };
  class Observer {
    constructor() { observers++; }
    observe() {}
    disconnect() {}
  }
  const stop = await window.ViewedHistoryTracking.startManaged({
    storage, document: window.document, IntersectionObserver: Observer, MutationObserver: window.MutationObserver,
    onStart: () => { started++; }, onView() {}
  });
  assert.equal(started, 0);
  assert.equal(observers, 0);
  listener({ viewedHistoryPaused: { newValue: false } }, 'local');
  assert.equal(started, 1);
  assert.equal(observers, 1);
  stop();
  window.close();
});

test('managed history pause removes the post-link click listener until resumed', async () => {
  const { window } = setup();
  const doc = window.document;
  doc.querySelector('main').innerHTML = article('1');
  const handlers = new Map();
  const add = doc.addEventListener.bind(doc);
  const remove = doc.removeEventListener.bind(doc);
  doc.addEventListener = (type, handler, options) => {
    if (type === 'click') handlers.set(type, handler);
    add(type, handler, options);
  };
  doc.removeEventListener = (type, handler, options) => {
    if (handlers.get(type) === handler) handlers.delete(type);
    remove(type, handler, options);
  };
  let onChanged;
  const storage = {
    local: { get: async () => ({}) },
    onChanged: { addListener: listener => { onChanged = listener; }, removeListener() {} }
  };
  class Observer {
    observe() {}
    disconnect() {}
  }
  const seen = [];
  const stop = await window.ViewedHistoryTracking.startManaged({
    storage, document: doc, IntersectionObserver: Observer, MutationObserver: window.MutationObserver,
    onView: post => seen.push(post)
  });
  const activate = () => handlers.get('click')?.({
    type: 'click', button: 0, isTrusted: true, target: doc.querySelector('time')
  });
  activate();
  onChanged({ viewedHistoryPaused: { newValue: true } }, 'local');
  assert.equal(handlers.has('click'), false);
  activate();
  assert.equal(seen.length, 1);
  onChanged({ viewedHistoryPaused: { newValue: false } }, 'local');
  activate();
  assert.equal(seen.length, 2);
  stop();
  assert.equal(handlers.has('click'), false);
  window.close();
});
