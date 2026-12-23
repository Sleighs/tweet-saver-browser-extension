const DB_NAME = 'x-post-saver-history';
const POSTS = 'posts';
const META = 'meta';

export function createHistoryStore(indexedDB) {
  let database;

  function open() {
    if (!database) {
      database = new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, 1);
        request.onupgradeneeded = () => {
          const db = request.result;
          db.createObjectStore(POSTS, { keyPath: 'statusId' }).createIndex('timestamp', 'timestamp');
          db.createObjectStore(META);
        };
        request.onsuccess = () => {
          request.result.onversionchange = () => {
            request.result.close();
            database = null;
          };
          resolve(request.result);
        };
        request.onerror = () => reject(request.error);
        request.onblocked = () => reject(new Error('History database is blocked'));
      }).catch(error => {
        database = null;
        throw error;
      });
    }
    return database;
  }

  async function write(posts, migrationOrigin) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction([POSTS, META], 'readwrite');
      const store = tx.objectStore(POSTS);
      const meta = tx.objectStore(META);
      let added = 0;
      const clearRequest = meta.get('clearedAt');
      clearRequest.onsuccess = () => {
        const clearedAt = clearRequest.result || 0;
        const importPosts = () => {
          const byId = new Map();
          for (const post of posts) {
            if (!post || !/^\d+$/.test(post.statusId) || !Number.isFinite(post.timestamp) || post.timestamp <= clearedAt) continue;
            if (!byId.has(post.statusId)) byId.set(post.statusId, []);
            byId.get(post.statusId).push(post);
          }
          for (const [statusId, entries] of byId) {
            const request = store.get(statusId);
            request.onsuccess = () => {
              let previous = request.result;
              if (!previous) added++;
              for (const post of entries) {
                const newer = !previous || post.timestamp >= previous.timestamp;
                const choose = key => (newer ? post[key] || previous?.[key] : previous?.[key] || post[key]) || '';
                const currentMedia = Array.isArray(post.mediaItems) ? post.mediaItems : [];
                const previousMedia = Array.isArray(previous?.mediaItems) ? previous.mediaItems : [];
                const currentMetrics = post.metrics || {};
                const previousMetrics = previous?.metrics || {};
                const interactions = [...new Set([
                  ...(Array.isArray(previous?.interactions) ? previous.interactions : []),
                  ...(Array.isArray(post.interactions) ? post.interactions : [])
                ].filter(value => typeof value === 'string'))];
                previous = {
                  ...previous,
                  ...post,
                  ...(newer ? {} : { timestamp: previous.timestamp, url: previous.url }),
                  username: choose('username'),
                  handle: choose('handle'),
                  time: choose('time'),
                  profileImageUrl: choose('profileImageUrl'),
                  text: choose('text'),
                  textPreview: choose('textPreview'),
                  mediaItems: currentMedia.length > previousMedia.length || (newer && currentMedia.length === previousMedia.length)
                    ? currentMedia : previousMedia,
                  metrics: Object.fromEntries(['replies', 'retweets', 'likes', 'views'].map(key => [
                    key, (newer ? currentMetrics[key] || previousMetrics[key] : previousMetrics[key] || currentMetrics[key]) || ''
                  ])),
                  interactions,
                  isReply: post.isReply === true || previous?.isReply === true ? true : null,
                  threadId: (newer ? post.threadId || previous?.threadId : previous?.threadId || post.threadId) || null
                };
              }
              store.put(previous);
            };
          }
          if (migrationOrigin) meta.put(true, `migrated:${migrationOrigin}`);
        };
        if (migrationOrigin) {
          const migrated = meta.get(`migrated:${migrationOrigin}`);
          migrated.onsuccess = () => {
            if (!migrated.result) importPosts();
          };
        } else {
          importPosts();
        }
      };
      tx.oncomplete = () => resolve({ added });
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('History write aborted'));
    });
  }

  async function list() {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(POSTS, 'readonly');
      const request = tx.objectStore(POSTS).index('timestamp').openCursor(null, 'prev');
      const posts = [];
      request.onsuccess = () => {
        const cursor = request.result;
        if (cursor) {
          posts.push(cursor.value);
          cursor.continue();
        }
      };
      tx.oncomplete = () => resolve(posts);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('History read aborted'));
    });
  }

  async function clear() {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction([POSTS, META], 'readwrite');
      tx.objectStore(POSTS).clear();
      tx.objectStore(META).put(Date.now(), 'clearedAt');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('History clear aborted'));
    });
  }

  async function remove(statusId) {
    if (typeof statusId !== 'string' || !/^\d+$/.test(statusId)) throw new Error('Invalid history status ID');
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(POSTS, 'readwrite');
      tx.objectStore(POSTS).delete(statusId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('History removal aborted'));
    });
  }

  async function needsMigration(origin) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(META, 'readonly');
      const request = tx.objectStore(META).get(`migrated:${origin}`);
      tx.oncomplete = () => resolve(!request.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('History migration check aborted'));
    });
  }

  return { write, list, clear, remove, needsMigration };
}
