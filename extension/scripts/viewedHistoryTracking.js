/* global chrome */
globalThis.ViewedHistoryTracking = (() => {
  const selector = 'article[data-testid="tweet"]';
  const HISTORY_PAUSED = 'viewedHistoryPaused';
  const REPLIES_PAUSED = 'viewedHistoryRepliesPaused';
  const focalPosts = new WeakMap();

  function postLink(article) {
    const time = article.querySelector('time');
    const link = time?.closest('a[href*="/status/"]') ||
      article.querySelector('[data-testid="User-Name"] a[href*="/status/"]');
    return link?.closest(selector) === article ? link : null;
  }

  function threadFor(article, statusId) {
    const page = location.pathname.match(/^\/[^/]+\/status\/(\d+)\/?$/);
    if (!page || page[1] === statusId) return null;
    const region = article.closest('[role="region"]');
    if (!region || article.querySelector('[data-testid="tweet-promoted-indicator"]')) return null;
    const matchesPage = candidate => postLink(candidate)?.pathname.match(/\/status\/(\d+)/)?.[1] === page[1];
    let focal = focalPosts.get(region);
    if (!focal || !region.contains(focal) || !matchesPage(focal)) {
      focal = Array.from(region.querySelectorAll(selector)).find(matchesPage);
      if (focal) focalPosts.set(region, focal);
    }
    if (!focal || !(focal.compareDocumentPosition(article) & Node.DOCUMENT_POSITION_FOLLOWING)) return null;
    const discovery = Array.from(region.querySelectorAll('[role="heading"], h1, h2, h3')).find(heading =>
      /^discover more$/i.test(heading.textContent.trim()) &&
      (focal.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING) &&
      (heading.compareDocumentPosition(article) & Node.DOCUMENT_POSITION_FOLLOWING)
    );
    return discovery ? null : page[1];
  }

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
    const link = postLink(article);
    if (!link) return null;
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
      const userName = article.querySelector('[data-testid="User-Name"]');
      const userText = userName?.innerText || userName?.textContent || '';
      const profileImage = Array.from(article.querySelectorAll('img[src*="/profile_images/"]')).find(image =>
        image.closest(selector) === article && !image.closest('[data-testid="quoteTweet"], [data-testid="card.wrapper"]')
      );
      const mediaItems = [];
      const belongsToPost = element => {
        if (element.closest(selector) !== article || element.closest('[data-testid="quoteTweet"], [data-testid="card.wrapper"]')) return false;
        const mediaLink = element.closest('a[href*="/status/"]');
        return !mediaLink || mediaLink.pathname.match(/\/status\/(\d+)/)?.[1] === match[2];
      };
      const metric = selector => {
        const element = article.querySelector(selector);
        if (!element || !belongsToPost(element)) return '';
        const value = (element.innerText || element.textContent || '').trim();
        return /^[\d,.]+[KMB]?$/i.test(value) ? value : '';
      };
      const metrics = {
        replies: metric('[data-testid="reply"]'),
        retweets: metric('[data-testid="retweet"], [data-testid="unretweet"]'),
        likes: metric('[data-testid="like"], [data-testid="unlike"]'),
        views: metric('a[href*="/analytics"]')
      };
      for (const image of article.querySelectorAll('[data-testid="tweetPhoto"] img[src*="/media/"]')) {
        if (belongsToPost(image) && image.src && !mediaItems.some(item => item.url === image.src)) {
          mediaItems.push({ type: 'image', url: image.src, alt: image.alt || '' });
        }
      }
      for (const video of article.querySelectorAll('video[poster]')) {
        if (belongsToPost(video) && video.poster && !mediaItems.some(item => item.thumbnailUrl === video.poster)) {
          mediaItems.push({ type: 'video', thumbnailUrl: video.poster, alt: video.title || '' });
        }
      }
      const threadId = threadFor(article, match[2]);
      return {
        statusId: match[2],
        url,
        username: userText.split('\n')[0] || '',
        handle: userText.match(/(?:^|\s)(@[a-zA-Z0-9_]{1,15})\b/)?.[1] || (match[1] !== 'i' ? `@${match[1]}` : ''),
        time: article.querySelector('time')?.getAttribute('datetime') || '',
        profileImageUrl: profileImage?.src || '',
        mediaItems,
        metrics,
        text,
        textPreview: text.length > 100 ? `${text.slice(0, 97)}...` : text,
        isReply: isReply || threadId ? true : null,
        ...(threadId ? { threadId } : {}),
        timestamp
      };
    } catch (error) {
      console.error('Unable to extract viewed post:', error);
      return null;
    }
  }

  function start({ onView, repliesPaused = false, document: doc = document, IntersectionObserver: IO = IntersectionObserver, MutationObserver: MO = MutationObserver }) {
    const observed = new WeakSet();
    const visible = new Set();
    const recorded = new WeakMap();
    const save = post => {
      Promise.resolve(onView(post)).catch(error => {
        console.error('Unable to save viewed post:', error);
      });
    };
    const record = article => {
      if (doc.visibilityState !== 'visible') return;
      const post = extractPost(article);
      if (!post || (repliesPaused && post.isReply)) return;
      const page = location.pathname.match(/^\/[^/]+\/status\/(\d+)\/?$/);
      const interaction = post.threadId ? 'replies' :
        page?.[1] === post.statusId ? 'post' :
          /^\/home\/?$/.test(location.pathname) ? 'feed' : null;
      post.interactions = interaction ? [interaction] : [];
      const signature = JSON.stringify([post.statusId, post.username, post.handle, post.time, post.profileImageUrl,
        post.mediaItems, post.metrics, post.text, post.isReply, post.threadId, interaction]);
      if (recorded.get(article) === signature) return;
      recorded.set(article, signature);
      Promise.resolve(onView(post)).catch(error => {
        recorded.delete(article);
        console.error('Unable to save viewed post:', error);
      });
    };
    const onPostClick = event => {
      if (!event.isTrusted || doc.visibilityState !== 'visible' ||
          (event.type === 'click' ? event.button !== 0 : event.button !== 1)) return;
      const link = event.target?.closest?.('a[href]');
      const article = link?.closest(selector);
      if (!article || postLink(article) !== link) return;
      const post = extractPost(article);
      if (!post || (repliesPaused && post.isReply)) return;
      post.interactions = ['clicked'];
      save(post);
    };
    doc.addEventListener('click', onPostClick, true);
    doc.addEventListener('auxclick', onPostClick, true);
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
      return articles;
    };
    observe(doc.documentElement);
    const mutations = new MO(records => {
      const changed = new Set();
      const refreshConversation = article => {
        const page = location.pathname.match(/^\/[^/]+\/status\/(\d+)\/?$/);
        if (!page || postLink(article)?.pathname.match(/\/status\/(\d+)/)?.[1] !== page[1]) return;
        const region = article.closest('[role="region"]');
        if (!region) return;
        for (const candidate of visible) {
          if (candidate.closest('[role="region"]') === region) changed.add(candidate);
        }
      };
      for (const mutation of records) {
        for (const node of mutation.addedNodes) {
          const articles = observe(node);
          if (articles) for (const article of articles) refreshConversation(article);
        }
        if (mutation.target.nodeType === 1) {
          const article = mutation.target.closest(selector);
          if (article) {
            if (visible.has(article)) changed.add(article);
            refreshConversation(article);
          }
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
    mutations.observe(doc.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['href', 'src', 'poster', 'alt'] });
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
      doc.removeEventListener('click', onPostClick, true);
      doc.removeEventListener('auxclick', onPostClick, true);
    };
  }

  async function startManaged({ storage, onView, onStart, ...options }) {
    let stopTracking;
    let stopped = false;
    let ready = false;
    const changesWhileLoading = {};
    let settings = {};
    const update = () => {
      if (stopTracking) stopTracking();
      stopTracking = null;
      if (!settings[HISTORY_PAUSED]) {
        if (onStart) onStart();
        stopTracking = start({ ...options, onView, repliesPaused: settings[REPLIES_PAUSED] === true });
      }
    };
    const onChanged = (changes, area) => {
      if (area !== 'local') return;
      let changed = false;
      for (const key of [HISTORY_PAUSED, REPLIES_PAUSED]) {
        if (changes[key]) {
          (ready ? settings : changesWhileLoading)[key] = changes[key].newValue;
          changed = true;
        }
      }
      if (changed && ready) update();
    };
    storage.onChanged.addListener(onChanged);
    try {
      const stored = await storage.local.get([HISTORY_PAUSED, REPLIES_PAUSED]);
      if (!stopped) {
        settings = { ...stored, ...changesWhileLoading };
        ready = true;
        update();
      }
    } catch (error) {
      storage.onChanged.removeListener(onChanged);
      throw error;
    }
    return () => {
      stopped = true;
      if (stopTracking) stopTracking();
      storage.onChanged.removeListener(onChanged);
    };
  }

  return { extractPost, start, startManaged, send, migrateLegacy };
})();
