/* global chrome */
globalThis.ViewedHistoryTracking = (() => {
  const selector = 'article[data-testid="tweet"]';

  async function send(method, data = {}) {
    const response = await chrome.runtime.sendMessage({ method, ...data });
    if (!response?.ok) throw new Error(response?.error || 'No response from history service');
    return response.result;
  }

  async function migrateLegacy() {
    const origin = location.origin;
    if (!await send('historyMigrationNeeded', { origin })) return;
    const posts = await new Promise((resolve, reject) => {
      const request = indexedDB.open('tweet-saver-viewed-posts');
      let absent = false;
      request.onupgradeneeded = () => {
        absent = true;
        request.transaction.abort();
      };
      request.onerror = () => absent ? resolve([]) : reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains('viewed-posts')) {
          db.close();
          resolve([]);
          return;
        }
        const tx = db.transaction('viewed-posts', 'readonly');
        const read = tx.objectStore('viewed-posts').getAll();
        tx.oncomplete = () => {
          db.close();
          resolve(read.result);
        };
        tx.onabort = tx.onerror = () => {
          db.close();
          reject(tx.error || new Error('Legacy history read failed'));
        };
      };
    });
    await send('historyMigrate', { origin, posts });
  }

  function extractPost(article, timestamp = Date.now()) {
    const time = article.querySelector('time');
    const link = time?.closest('a[href*="/status/"]') ||
      article.querySelector('[data-testid="User-Name"] a[href*="/status/"]');
    if (!link || link.closest(selector) !== article) return null;
    let url;
    try {
      const parsed = new URL(link.href, location.origin);
      const match = parsed.pathname.match(/^\/([^/]+)\/status\/(\d+)(?:\/|$)/);
      if (!match || !['x.com', 'twitter.com'].includes(parsed.hostname)) return null;
      url = `https://${parsed.hostname}/${match[1]}/status/${match[2]}`;
      const body = article.querySelector('[data-testid="tweetText"]');
      const isReply = Array.from(article.querySelectorAll('span')).some(span =>
        span.closest(selector) === article &&
        !span.closest('[data-testid="tweetText"], [data-testid="User-Name"], button, [role="button"]') &&
        (!body || Boolean(span.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING)) &&
        /^Replying to$/i.test(span.textContent.trim())
      );
      const text = body?.innerText || body?.textContent || '';
      return {
        statusId: match[2],
        url,
        username: article.querySelector('[data-testid="User-Name"]')?.innerText?.split('\n')[0] || '',
        textPreview: text.length > 100 ? `${text.slice(0, 97)}...` : text,
        isReply: isReply ? true : null,
        timestamp
      };
    } catch (error) {
      console.error('Unable to extract viewed post:', error);
      return null;
    }
  }

  function start({ onView, document: doc = document, IntersectionObserver: IO = IntersectionObserver, MutationObserver: MO = MutationObserver }) {
    const observed = new WeakSet();
    const visible = new Set();
    const recorded = new WeakMap();
    const record = article => {
      if (doc.visibilityState !== 'visible') return;
      const post = extractPost(article);
      if (!post) return;
      const signature = `${post.statusId}|${post.username}|${post.textPreview}|${post.isReply}`;
      if (recorded.get(article) === signature) return;
      recorded.set(article, signature);
      Promise.resolve(onView(post)).catch(error => {
        recorded.delete(article);
        console.error('Unable to save viewed post:', error);
      });
    };
    const observer = new IO(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting && entry.intersectionRect.width > 0 && entry.intersectionRect.height > 0) {
          visible.add(entry.target);
          record(entry.target);
        } else {
          visible.delete(entry.target);
          recorded.delete(entry.target);
        }
      }
    }, { threshold: [0, 0.000001] });
    const observe = node => {
      if (node.nodeType !== 1) return;
      const articles = node.matches(selector) ? [node, ...node.querySelectorAll(selector)] : node.querySelectorAll(selector);
      for (const article of articles) {
        if (!observed.has(article)) {
          observed.add(article);
          observer.observe(article);
        }
      }
    };
    observe(doc.documentElement);
    const mutations = new MO(records => {
      const changed = new Set();
      for (const mutation of records) {
        for (const node of mutation.addedNodes) observe(node);
        if (mutation.target.nodeType === 1) {
          const article = mutation.target.closest(selector);
          if (article && visible.has(article)) changed.add(article);
        }
        for (const node of mutation.removedNodes) {
          if (node.nodeType !== 1) continue;
          if (node.matches(selector)) {
            visible.delete(node);
            observed.delete(node);
            recorded.delete(node);
            observer.unobserve(node);
          }
          node.querySelectorAll(selector).forEach(article => {
            visible.delete(article);
            observed.delete(article);
            recorded.delete(article);
            observer.unobserve(article);
          });
        }
      }
      for (const article of changed) record(article);
    });
    mutations.observe(doc.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['href'] });
    const onVisibilityChange = () => {
      if (doc.visibilityState === 'visible') {
        for (const article of visible) {
          recorded.delete(article);
          record(article);
        }
      }
    };
    doc.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      observer.disconnect();
      mutations.disconnect();
      doc.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }
  return { extractPost, start, send, migrateLegacy };
})();
