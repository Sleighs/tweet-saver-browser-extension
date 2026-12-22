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
