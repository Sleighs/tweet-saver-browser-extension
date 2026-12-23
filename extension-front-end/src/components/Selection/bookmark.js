/* global chrome */
export async function bookmarkPost(post) {
  const statusId = post.statusId || post.url?.match(/\/status\/(\d+)/)?.[1];
  if (!statusId) throw new Error('Post has no valid status ID');
  const [local, sync] = await Promise.all([
    chrome.storage.local.get(['tweets', 'tweetUrls']),
    chrome.storage.sync.get('tweets')
  ]);
  const localTweets = JSON.parse(local.tweets || '[]');
  const syncTweets = JSON.parse(sync.tweets || '[]');
  const samePost = tweet => (tweet.statusId || tweet.url?.match(/\/status\/(\d+)/)?.[1]) === statusId;
  if ([...localTweets, ...syncTweets].some(samePost)) return;
  const url = post.url || `https://x.com/i/status/${statusId}`;
  const now = new Date().toISOString();
  const tweet = {
    ...post, statusId, url,
    username: post.username || 'Unknown author',
    handle: post.handle || '',
    text: post.text || post.textPreview || '',
    mediaItems: post.mediaItems || [],
    likes: post.likes || post.metrics?.likes || '',
    retweets: post.retweets || post.metrics?.retweets || '',
    replies: post.replies || post.metrics?.replies || '',
    views: post.views || post.metrics?.views || '',
    savedAt: now, lastUpdated: now, storageType: 'local'
  };
  const urls = JSON.parse(local.tweetUrls || '[]');
  await chrome.storage.local.set({
    tweets: JSON.stringify([...localTweets, tweet]),
    tweetUrls: JSON.stringify([...new Set([...urls, url])])
  });
}
