import { createHistoryStore } from './viewedHistoryStore.mjs';

const historyStore = createHistoryStore(indexedDB);

let settings = {
  debugMode: false,
};

// Debug logging system
const getDebugMode = () => settings?.debugMode || false;

const debug = {
  log: (message, ...args) => {
    if (getDebugMode()) {
      console.log(`X Post Saver ${message}`, ...args);
    }
  },
  error: (message, error, ...args) => {
    if (getDebugMode()) {
      console.error(`X Post Saver ${message}:`, error, ...args);
    }
  },
  warn: (message, ...args) => {
    if (getDebugMode()) {
      console.warn(`X Post Saver ${message}`, ...args);
    }
  }
};

// Update initialization
const initializeDebugMode = (enabled) => {
  if (!settings) settings = {};
  settings.debugMode = enabled;
  if (enabled) {
    console.log('X Post Saver Debug mode initialized:', enabled);
  }
};

const browser = chrome || browser;

const defaultOptions = {
  // General Settings
  enableExtension: true,
  saveLastTweetEnabled: true,
  browserStorageType: 'local',
  debugMode: false,
  notificationsEnabled: true,
  autoSave: false,
  saveDelay: 500,
  saveOnlyMedia: false,
  saveTweetMetadata: true,
  saveIconStyle: 'cloud',
  saveIconPosition: 'bottom',
  saveButtonHoverOnly: false,
  openButtonHoverOnly: true,
  showStorageIndicator: false,

  // Storage Settings
  maxTweets: 1000,
  autoCleanup: false,
  cleanupThreshold: 900,
  backupEnabled: false,
  backupFrequency: 'weekly',

  // Advanced Settings
  customCSS: '',
  retryAttempts: 3,
  retryDelay: 1000,
  customEndpoint: '',
  storageType: 'local',

  // Add timestamp
  lastSaved: Date.now()
};

const STORAGE_KEYS = {
  SETTINGS: 'settings',
  SAVED_POSTS: 'tweets',
  SAVED_URLS: 'tweetUrls'
};

// Options stored in chrome.storage.sync
let options = {};

// Saved tweets
let tweetUrls = [];
let tweets = [];

// Initial setup
browser.runtime.onInstalled.addListener(async () => {
  try {
    // Check for existing settings first
    const [localSettings, syncSettings] = await Promise.all([
      browser.storage.local.get('settings'),
      browser.storage.sync.get('settings')
    ]);

    // Parse existing settings if they exist
    const local = localSettings.settings ? JSON.parse(localSettings.settings) : null;
    const sync = syncSettings.settings ? JSON.parse(syncSettings.settings) : null;
    
    // Use existing settings or create new ones
    const initialSettings = {
      ...defaultOptions,
      ...(local || sync || {}), // Preserve existing settings if they exist
      lastSaved: Date.now(),
      extensionInstalled: true
    };

    settings = { ...initialSettings};

    // Save settings to both storages
    const settingsString = JSON.stringify(initialSettings);
    await Promise.all([
      browser.storage.local.set({ settings: settingsString }),
      browser.storage.sync.set({ settings: settingsString })
    ]);

    // Initialize debug mode from settings
    initializeDebugMode(initialSettings.debugMode);
    debug.log("Extension installed/updated - settings initialized", initialSettings);

    // Update icon and get tweets
    await updateIcon();
    await getTweetsFromStorage();
  } catch (error) {
    debug.error('Error in onInstalled:', error);
    
    // Fallback to ensure icon is set
    await browser.action.setIcon({
      path: {
        "16": "../images/icon-16.png",
        "32": "../images/icon-32.png"
      }
    });
  }
});

// Listen for storage changes
browser.storage.onChanged.addListener((changes, areaName) => {
  if (changes.settings) {
    try {
      const newSettings = changes.settings.newValue;
      const oldSettings = changes.settings.oldValue;
      
      // Only update if the new settings are more recent
      if (!oldSettings || (newSettings.lastSaved > oldSettings.lastSaved)) {
        options = {
          ...options,
          ...newSettings
        };
        //initializeDebugMode(options.debugMode);
        debug.log("Settings updated from storage", options);
      }
    } catch (error) {
      debug.error('Error parsing settings change:', error);
    }
  }
});

// Listen for messages from content script
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const methods = {
    historyList: () => historyStore.list(),
    historyClear: () => historyStore.clear(),
    historyRemove: () => historyStore.remove(message.statusId),
    historyWrite: () => historyStore.write([message.post]),
    historyMigrationNeeded: () => historyStore.needsMigration(message.origin),
    historyMigrate: () => historyStore.write(message.posts, message.origin)
  };
  if (Object.prototype.hasOwnProperty.call(methods, message.method)) {
    methods[message.method]()
      .then(result => {
        sendResponse({ ok: true, result });
        if (['historyWrite', 'historyMigrate', 'historyClear', 'historyRemove'].includes(message.method)) {
          chrome.runtime.sendMessage({ method: 'historyChanged' }, () => {
            const error = chrome.runtime.lastError;
            if (error && !error.message.includes('Receiving end does not exist')) {
              console.error('Unable to notify history views:', error.message);
            }
          });
        }
      })
      .catch(error => {
        console.error('Viewed history operation failed:', error);
        sendResponse({ ok: false, error: error.message });
      });
    return true;
  }
  if (message.method === 'getStorageData') {
    getDataFromStorage().then(data => sendResponse(data));
    return true;  // Keep the message channel open for async response
  }
});

async function updateIcon(forceEnabled) {
  try {
    const iconPath = forceEnabled === false ? {
      "16": "../images/icon-16-gray.png",
      "32": "../images/icon-32-gray.png"
    } : {
      "16": "../images/icon-16.png",
      "32": "../images/icon-32.png"
    };

    await browser.action.setIcon({ path: iconPath });
    debug.log('Icon updated:', forceEnabled !== false ? 'enabled' : 'disabled');
  } catch (err) {
    debug.error('Error updating Icon', err);
    // Fallback to enabled icon
    await browser.action.setIcon({
      path: {
        "16": "../images/icon-16.png",
        "32": "../images/icon-32.png"
      }
    });
  }
}

// Handle messages from the content script
browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.method?.startsWith('history')) return false;
  switch (message.method) {
    case 'updateIcon':
    case 'toggleExtension':
    case 'enableExtension':
      updateIcon(message.enabled);
      break;

    case 'saveTweetUrl':
      debug.log('saveTweetUrl:', message.url);
      tweetUrls.push(message.url);
      saveToStorage();
      break;

    case 'deleteAllTweetUrls':
      debug.log('deleteAllTweetUrls');
      tweetUrls = [];
      saveToStorage();
      break;

    case 'saveTweet':
      debug.log('saveTweet:', message.tweet);
      tweets.push(message.tweet);
      saveToStorage();
      break;
    
    case 'deleteAllTweets':
      debug.log('deleteAllTweets');
      tweets = [];
      tweetUrls = [];
      saveToStorage();
      // Notify all tabs that tweets have been deleted
      browser.tabs.query({}, (tabs) => {
        tabs.forEach(tab => {
          browser.tabs.sendMessage(tab.id, { method: 'tweetsDeleted' }).catch(() => {
            // Ignore errors for inactive tabs
          });
        });
      });
      break;

    case 'getTweetUrls':
      debug.log('getTweetUrls:', tweetUrls);
      sendResponse({ tweetUrls });
      break;

    default:
      debug.warn('Unknown message method:', message.method);
  }

  // Required to return true to use sendResponse asynchronously
  return true;
});

// Fetch tweets and URLs from local storage
async function getTweetsFromStorage() {
  try {
    // Get current storage type setting
    const { options } = await browser.storage.sync.get('options');
    const storageArea = options?.storageType === 'sync' ? browser.storage.sync : browser.storage.local;
    
    const result = await storageArea.get([STORAGE_KEYS.SAVED_URLS, STORAGE_KEYS.SAVED_POSTS]);
    
    // Parse data carefully
    const parseStorageData = (data) => {
      try {
        return typeof data === 'string' ? JSON.parse(data) : (Array.isArray(data) ? data : []);
      } catch (e) {
        debug.error('Error parsing storage data:', e);
        return [];
      }
    };

    tweetUrls = parseStorageData(result[STORAGE_KEYS.SAVED_URLS]);
    tweets = parseStorageData(result[STORAGE_KEYS.SAVED_POSTS]);
    
    debug.log('Retrieved from ' + (options?.storageType || 'local') + ' storage:', { tweetUrls, tweets });
  } catch (error) {
    debug.error('Error getting tweets from storage:', error);
  }
}

// Save tweets and URLs to local storage
async function saveToStorage() {
  try {
    // Get current storage type setting
    const { options } = await browser.storage.sync.get('options');
    const storageArea = options?.storageType === 'sync' ? browser.storage.sync : browser.storage.local;
    
    const data = {
      [STORAGE_KEYS.SAVED_URLS]: JSON.stringify(tweetUrls),
      [STORAGE_KEYS.SAVED_POSTS]: JSON.stringify(tweets)
    };
    
    await storageArea.set(data);
    debug.log('Saved to ' + (options?.storageType || 'local') + ' storage:', { tweetUrls, tweets });
  } catch (error) {
    debug.error('Error saving to storage:', error);
  }
}

// Function to get data from storage
async function getDataFromStorage() {
  try {
    // Get data from both storages
    const [localData, syncData] = await Promise.all([
      chrome.storage.local.get([STORAGE_KEYS.SAVED_URLS, STORAGE_KEYS.SAVED_POSTS]),
      chrome.storage.sync.get([STORAGE_KEYS.SAVED_URLS, STORAGE_KEYS.SAVED_POSTS])
    ]);

    // Parse data carefully
    const parseStorageData = (data, key) => {
      try {
        const value = data[key];
        return typeof value === 'string' ? JSON.parse(value) : (Array.isArray(value) ? value : []);
      } catch (e) {
        debug.error('Error parsing storage data:', e);
        return [];
      }
    };

    // Parse and combine data
    const localTweetUrls = parseStorageData(localData, STORAGE_KEYS.SAVED_URLS);
    const syncTweetUrls = parseStorageData(syncData, STORAGE_KEYS.SAVED_URLS);
    const localTweets = parseStorageData(localData, STORAGE_KEYS.SAVED_POSTS);
    const syncTweets = parseStorageData(syncData, STORAGE_KEYS.SAVED_POSTS);

    // Combine and deduplicate
    const uniqueTweets = Array.from(new Map([...localTweets, ...syncTweets].map(tweet => [tweet.url, tweet])).values());
    const uniqueUrls = [...new Set([...localTweetUrls, ...syncTweetUrls])];

    return {
      tweetUrls: uniqueUrls,
      tweets: uniqueTweets
    };
  } catch (error) {
    debug.error('Error getting data from storage:', error);
    return { tweetUrls: [], tweets: [] };
  }
}