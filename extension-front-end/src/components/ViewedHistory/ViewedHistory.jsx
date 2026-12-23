/* global chrome */
import { useEffect, useMemo, useRef, useState } from 'react';
import TweetCard from '../TweetCard/TweetCard';
import { groupHistory } from './groupHistory';
import Selection, { useSelection } from '../Selection/Selection';
import { bookmarkPost } from '../Selection/bookmark';
import './ViewedHistory.css';

const FILTER_KEY = 'viewedHistoryIgnoreReplies';
const HISTORY_PAUSED = 'viewedHistoryPaused';
const REPLIES_PAUSED = 'viewedHistoryRepliesPaused';
const INTERACTION_LABELS = [
  ['feed', 'Viewed in home feed'],
  ['replies', 'Viewed among replies'],
  ['post', 'Viewed on post page'],
  ['clicked', 'Post link clicked']
];

async function historyRequest(method, payload = {}) {
  const response = await chrome.runtime.sendMessage({ method, ...payload });
  if (!response?.ok) throw new Error(response?.error || 'No response from history service');
  return response.result;
}

const ViewedHistory = () => {
  const [posts, setPosts] = useState([]);
  const [ignoreReplies, setIgnoreReplies] = useState(false);
  const [historyPaused, setHistoryPaused] = useState(false);
  const [repliesPaused, setRepliesPaused] = useState(false);
  const [expanded, setExpanded] = useState(() => new Set());
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [mediaType, setMediaType] = useState('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const selection = useSelection();
  const loadVersion = useRef(0);
  const settingsVersion = useRef(0);

  const load = async () => {
    const version = ++loadVersion.current;
    const settingsAtStart = settingsVersion.current;
    setLoading(true);
    setError('');
    try {
      const [history, stored] = await Promise.all([
        historyRequest('historyList'),
        chrome.storage.local.get([FILTER_KEY, HISTORY_PAUSED, REPLIES_PAUSED])
      ]);
      if (version !== loadVersion.current) return;
      setPosts(history);
      if (settingsAtStart === settingsVersion.current) {
        setIgnoreReplies(stored[FILTER_KEY] === true);
        setHistoryPaused(stored[HISTORY_PAUSED] === true);
        setRepliesPaused(stored[REPLIES_PAUSED] === true);
      }
    } catch (err) {
      console.error('Error loading viewed history:', err);
      if (version === loadVersion.current) setError('Could not load view history. Please try again.');
    } finally {
      if (version === loadVersion.current) setLoading(false);
    }
  };

  useEffect(() => {
    const versionRef = loadVersion;
    load();
    let timer;
    const onMessage = message => {
      if (message.method === 'historyChanged') {
        clearTimeout(timer);
        timer = setTimeout(load, 150);
      }
    };
    chrome.runtime.onMessage.addListener(onMessage);
    const onStorageChanged = (changes, area) => {
      if (area !== 'local') return;
      if (changes[FILTER_KEY] || changes[HISTORY_PAUSED] || changes[REPLIES_PAUSED]) settingsVersion.current++;
      if (changes[FILTER_KEY]) setIgnoreReplies(changes[FILTER_KEY].newValue === true);
      if (changes[HISTORY_PAUSED]) setHistoryPaused(changes[HISTORY_PAUSED].newValue === true);
      if (changes[REPLIES_PAUSED]) setRepliesPaused(changes[REPLIES_PAUSED].newValue === true);
    };
    chrome.storage.onChanged.addListener(onStorageChanged);
    return () => {
      clearTimeout(timer);
      chrome.runtime.onMessage.removeListener(onMessage);
      chrome.storage.onChanged.removeListener(onStorageChanged);
      versionRef.current++;
    };
  }, []);

  const changeSetting = async (key, setValue, event) => {
    const value = event.target.checked;
    setBusy(true);
    try {
      await chrome.storage.local.set({ [key]: value });
      setValue(value);
      setError('');
    } catch (err) {
      console.error('Error saving history setting:', err);
      setError('Could not save the history setting. Please try again.');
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
      setExpanded(new Set());
      setError('');
    } catch (err) {
      console.error('Error clearing viewed history:', err);
      setError('Could not clear view history. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const visiblePosts = useMemo(() => posts.filter(post => !ignoreReplies || post.isReply !== true), [posts, ignoreReplies]);
  const filtering = Boolean(searchQuery.trim() || mediaType !== 'all' || dateFrom || dateTo);
  const matchingIds = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const start = dateFrom ? new Date(`${dateFrom}T00:00:00`).getTime() : null;
    const end = dateTo ? new Date(`${dateTo}T00:00:00`) : null;
    if (end) end.setDate(end.getDate() + 1);
    return new Set(visiblePosts.filter(post => {
      const textMatches = !query || [post.text || post.textPreview, post.username, post.handle]
        .some(value => typeof value === 'string' && value.toLowerCase().includes(query));
      const media = Array.isArray(post.mediaItems) ? post.mediaItems : [];
      const mediaMatches = mediaType === 'all' ||
        (mediaType === 'none' ? media.length === 0 : media.some(item => item.type === mediaType));
      const dateMatches = (start === null || post.timestamp >= start) &&
        (end === null || post.timestamp < end.getTime());
      return textMatches && mediaMatches && dateMatches;
    }).map(post => post.statusId));
  }, [visiblePosts, searchQuery, mediaType, dateFrom, dateTo]);
  const groups = useMemo(() => {
    const grouped = groupHistory(visiblePosts);
    if (!filtering) return grouped;
    const retainMatches = node => {
      const children = node.children.map(retainMatches).filter(Boolean);
      return matchingIds.has(node.id) || children.length ? { ...node, children } : null;
    };
    return grouped.map(retainMatches).filter(Boolean);
  }, [visiblePosts, filtering, matchingIds]);
  const shownPosts = useMemo(() => {
    const shown = [];
    const stack = [...groups];
    while (stack.length) {
      const node = stack.pop();
      if (node.post) shown.push([node.id, node.post]);
      if (filtering || expanded.has(node.id)) {
        for (const child of node.children) stack.push(child);
      }
    }
    return shown;
  }, [groups, expanded, filtering]);
  const toggle = id => setExpanded(current => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });
  const renderItem = node => {
    const { post, children, id } = node;
    const interactions = Array.isArray(post?.interactions) ? post.interactions : [];
    const tweet = {
      username: post ? post.username || 'Unknown author' : 'Post not in history',
      handle: post?.handle || '',
      url: `https://x.com/i/status/${id}`,
      text: post?.text || post?.textPreview || '',
      time: post?.time || '',
      profileImageUrl: post?.profileImageUrl || '',
      mediaItems: Array.isArray(post?.mediaItems) ? post.mediaItems : [],
      metrics: post?.metrics,
      viewedAt: post?.timestamp,
      storageType: 'local'
    };
    return (
      <TweetCard key={id} tweet={tweet} isHistory selection={selection.active && post ? {
        checked: selection.selected.has(id),
        disabled: selection.busy,
        onChange: () => selection.toggle(id, post)
      } : undefined}>
        {post && (
          <div className="viewed-history-interactions">
            Encountered: {INTERACTION_LABELS.filter(([key]) => interactions.includes(key)).map(([, label]) => label).join(', ') || 'Unknown'}
          </div>
        )}
        {filtering && post && !matchingIds.has(id) && <div className="viewed-history-context">Thread context</div>}
        {!filtering && children.length > 0 && (
          <button type="button" className="viewed-history-replies-toggle" aria-expanded={expanded.has(id)} onClick={() => toggle(id)}>
            {expanded.has(id) ? 'Hide' : 'Show'} {children.length} {children.length === 1 ? 'reply' : 'replies'}
          </button>
        )}
        {children.length > 0 && (filtering || expanded.has(id)) && (
          <div className="viewed-history-replies">{children.map(renderItem)}</div>
        )}
      </TweetCard>
    );
  };

  return (
    <div className="viewed-history">
      <div className="viewed-history-heading">
        <div className="viewed-history-title">
          <h2>Recently Viewed Posts</h2>
          <button type="button" className="viewed-history-search-toggle" aria-label="Search and filter history" aria-expanded={searchOpen} aria-controls="viewed-history-search" onClick={() => setSearchOpen(open => !open)}>
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <circle cx="11" cy="11" r="7" stroke="currentColor" strokeWidth="2" />
              <path d="M16 16l5 5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        <p className="viewed-history-description">
          Posts visible on X are collected locally on this browser when on.
        </p>
        <section className="viewed-history-settings" aria-label="History options">
          <div className="viewed-history-settings-row">
            <h3>Display</h3>
            <div className="viewed-history-settings-options">
              <label>
                <input type="checkbox" checked={ignoreReplies} disabled={busy || loading} onChange={event => changeSetting(FILTER_KEY, setIgnoreReplies, event)} />
                <span>Hide replies</span>
              </label>
            </div>
          </div>
          <div className="viewed-history-settings-row">
            <div className="viewed-history-settings-heading">
              <h3>Collection</h3>
              <span className="viewed-history-paused" role="status">
                {historyPaused ? 'Collection paused' : repliesPaused ? 'Reply collection paused' : ''}
              </span>
            </div>
            <div className="viewed-history-settings-options">
              <label>
                <input type="checkbox" checked={historyPaused} disabled={busy || loading} onChange={event => changeSetting(HISTORY_PAUSED, setHistoryPaused, event)} />
                <span>Pause history collection</span>
              </label>
              <label>
                <input type="checkbox" checked={repliesPaused} disabled={busy || loading || historyPaused} onChange={event => changeSetting(REPLIES_PAUSED, setRepliesPaused, event)} />
                <span>Pause reply collection</span>
              </label>
            </div>
          </div>
          <div className="viewed-history-actions">
            <button type="button" onClick={load} disabled={busy || loading}>Refresh</button>
            <button type="button" className="viewed-history-clear" onClick={clearHistory} disabled={busy || loading || selection.active}>Clear history</button>
          </div>
        </section>
        <section id="viewed-history-search" className="viewed-history-search" aria-label="Search and filter history" hidden={!searchOpen}>
          <label>
            <span>Search posts or authors</span>
            <input type="search" placeholder="Search posts..." value={searchQuery} onChange={event => setSearchQuery(event.target.value)} />
          </label>
          <label>
            <span>Media type</span>
            <select value={mediaType} onChange={event => setMediaType(event.target.value)}>
              <option value="all">All posts</option>
              <option value="image">Images</option>
              <option value="video">Videos</option>
              <option value="none">No media</option>
            </select>
          </label>
          <label>
            <span>Viewed from</span>
            <input type="date" value={dateFrom} onChange={event => setDateFrom(event.target.value)} />
          </label>
          <label>
            <span>Viewed through</span>
            <input type="date" value={dateTo} onChange={event => setDateTo(event.target.value)} />
          </label>
          <button type="button" onClick={() => { setSearchQuery(''); setMediaType('all'); setDateFrom(''); setDateTo(''); }} disabled={!filtering}>Clear search and filters</button>
        </section>
      </div>
      {error && <p className="viewed-history-error" role="alert">{error}</p>}
      {loading ? (
        <div className="viewed-history-loading" role="status">Loading viewed posts...</div>
      ) : (
        <>
          {!error && <div className="viewed-history-count" role="status">Showing {shownPosts.length.toLocaleString()} of {posts.length.toLocaleString()} posts &middot; {matchingIds.size.toLocaleString()} matching {matchingIds.size === 1 ? 'post' : 'posts'}</div>}
          <Selection selection={selection} visible={shownPosts} onBookmark={bookmarkPost} onRemove={async post => {
            await historyRequest('historyRemove', { statusId: post.statusId });
            loadVersion.current++;
            setLoading(false);
            setPosts(current => current.filter(item => item.statusId !== post.statusId));
          }} removeDescription="Saved posts will not be deleted." />
          {!error && groups.length === 0 ? (
            <div className="viewed-history-empty">
              {posts.length ? 'No posts match the current search and filters.' : 'No viewed posts yet. After installing or updating the extension, reload your X tabs and browse to collect history.'}
            </div>
          ) : (
            <div className="viewed-history-list">{groups.map(renderItem)}</div>
          )}
        </>
      )}
    </div>
  );
};

export default ViewedHistory;
