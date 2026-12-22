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
          for (const post of posts) {
            if (!post || !/^\d+$/.test(post.statusId) || !Number.isFinite(post.timestamp) || post.timestamp <= clearedAt) continue;
            const request = store.get(post.statusId);
            request.onsuccess = () => {
              const previous = request.result;
              if (!previous) added++;
              const newer = !previous || post.timestamp >= previous.timestamp;
              store.put({
                ...previous,
                ...post,
                ...(newer ? {} : { timestamp: previous.timestamp, url: previous.url }),
                username: (newer ? post.username || previous?.username : previous?.username || post.username) || '',
                textPreview: (newer ? post.textPreview || previous?.textPreview : previous?.textPreview || post.textPreview) || '',
                isReply: post.isReply === true || previous?.isReply === true ? true : null
              });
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

  return { write, list, clear, needsMigration };
}
