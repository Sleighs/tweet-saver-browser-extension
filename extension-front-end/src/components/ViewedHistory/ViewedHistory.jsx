/* global chrome */
import { useEffect, useState } from 'react';
import './ViewedHistory.css';

const FILTER_KEY = 'viewedHistoryIgnoreReplies';

async function historyRequest(method) {
  const response = await chrome.runtime.sendMessage({ method });
  if (!response?.ok) throw new Error(response?.error || 'No response from history service');
  return response.result;
}

const ViewedHistory = () => {
  const [posts, setPosts] = useState([]);
  const [ignoreReplies, setIgnoreReplies] = useState(false);
  const [scrollCount, setScrollCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const [history, stored] = await Promise.all([
        historyRequest('historyList'),
        chrome.storage.local.get([FILTER_KEY, 'xpostsaver-scrollcount'])
      ]);
      setPosts(history);
      setIgnoreReplies(stored[FILTER_KEY] === true);
      setScrollCount(stored['xpostsaver-scrollcount'] || 0);
    } catch (err) {
      console.error('Error loading viewed history:', err);
      setError('Could not load view history. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const changeFilter = async (event) => {
    const value = event.target.checked;
    setBusy(true);
    try {
      await chrome.storage.local.set({ [FILTER_KEY]: value });
      setIgnoreReplies(value);
      setError('');
    } catch (err) {
      console.error('Error saving history filter:', err);
      setError('Could not save the reply filter. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const clearHistory = async () => {
    if (!window.confirm('Clear all locally stored view history? Saved posts will not be deleted.')) return;
    setBusy(true);
    try {
      await historyRequest('historyClear');
      setPosts([]);
      setError('');
    } catch (err) {
      console.error('Error clearing viewed history:', err);
      setError('Could not clear view history. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const visiblePosts = posts.filter(post => !ignoreReplies || post.isReply !== true);

  return (
    <div className="viewed-history">
      <div className="viewed-history-header">
        <h2>Recently Viewed Posts</h2>
        <div className="viewed-history-stats">
          <span className="viewed-history-count">{visiblePosts.length} posts shown</span>
          <span className="viewed-history-scroll-count">Total scrolled: {scrollCount.toLocaleString()}</span>
        </div>
      </div>
      <p className="viewed-history-description">
        Posts visible on X are collected locally on this browser. Reply detection is best effort;
        unidentified replies remain visible. Clearing history does not remove saved posts.
      </p>
      <div className="viewed-history-controls">
        <label><input type="checkbox" checked={ignoreReplies} disabled={busy || loading} onChange={changeFilter} /> Ignore replies</label>
        <button type="button" onClick={load} disabled={busy || loading}>Refresh</button>
        <button type="button" onClick={clearHistory} disabled={busy || loading}>Clear history</button>
      </div>
      {error && <p className="viewed-history-error" role="alert">{error}</p>}
      {loading ? (
        <div className="viewed-history-loading" role="status">Loading viewed posts...</div>
      ) : !error && visiblePosts.length === 0 ? (
        <div className="viewed-history-empty">
          {posts.length ? 'No posts match the reply filter.' : 'No viewed posts yet. Browse X to collect history.'}
        </div>
      ) : (
        <div className="viewed-history-list">
          {visiblePosts.map(post => {
            const timestamp = new Date(post.timestamp);
            return (
              <div key={post.statusId} className="viewed-history-item">
                <div className="viewed-history-item-content">
                  <div className="viewed-history-item-header">
                    <span className="viewed-history-item-username">{post.username || 'Unknown author'}</span>
                    <span className="viewed-history-item-time">
                      {Number.isNaN(timestamp.getTime()) ? 'Unknown time' : timestamp.toLocaleString()}
                    </span>
                  </div>
                  {post.textPreview && <p className="viewed-history-item-text">{post.textPreview}</p>}
                  <a href={`https://x.com/i/status/${post.statusId}`} target="_blank" rel="noopener noreferrer" className="viewed-history-item-link">View Post</a>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default ViewedHistory;
