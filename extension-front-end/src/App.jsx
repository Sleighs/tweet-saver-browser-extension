/* global chrome */
import { useState, useEffect } from 'react';
import './App.css';
import TweetList from './components/TweetList/TweetList';
import OptionsPanel from './components/OptionsPanel/OptionsPanel';
import ViewedHistory from './components/ViewedHistory/ViewedHistory';
// import Collections from './components/Collections/Collections';
// import FeedArchive from './components/FeedArchive/FeedArchive';
import About from './components/About/About';
import { useSettings } from './contexts/SettingsContext';

const TABS = [
  {
    id: 'tweets',
    label: 'Saved Posts',
    icon: '🐦',
    component: TweetList
  },
  {
    id: 'history',
    label: 'View History',
    icon: '📜',
    component: ViewedHistory
  },
  // {
  //   id: 'feedArchive',
  //   label: 'Feed Archive',
  //   icon: '📜',
  //   component: FeedArchive
  // },
  // {
  //   id: 'collections',
  //   label: 'Collections',
  //   icon: '📑',
  //   component: Collections
  // },
  {
    id: 'settings',
    label: 'Settings',
    icon: '⚙️',
    component: OptionsPanel
  },
  {
    id: 'about',
    label: 'About',
    icon: 'ℹ️',
    component: About
  }
];

// Inner App component that uses the settings context
const AppContent = () => {
  const { settings, isLoading: isSettingsLoading, updateSettings, showNotification } = useSettings();
  const [activeTab, setActiveTab] = useState('tweets');
  const [savedTweets, setSavedTweets] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [panelError, setPanelError] = useState('');
  const [windowId, setWindowId] = useState(null);
  const isPopup = new URLSearchParams(window.location.search).has('popup');
  const isSidePanel = new URLSearchParams(window.location.search).has('sidepanel');

  const loadTweets = async () => {
    try {
      // Check if we're offline
      if (!navigator.onLine || !chrome.storage) {
        setError('You are offline. Please check your internet connection and try again.');
        // Update to get saved tweets from localstorage cookie
        setSavedTweets([]); // Set empty array to prevent undefined errors
        return;
      } 

      // Get tweets from both storage types
      const [localResult, syncResult] = await Promise.all([
        chrome.storage?.local.get('tweets'),
        chrome.storage?.sync.get('tweets')
      ]);

      // Parse tweets from both storages
      const localTweets = localResult.tweets ? JSON.parse(localResult.tweets) : [];
      const syncTweets = syncResult.tweets ? JSON.parse(syncResult.tweets) : [];

      // Combine and deduplicate tweets based on URL
      const allTweets = [...localTweets, ...syncTweets];
      const uniqueTweets = Array.from(
        new Map(allTweets.map(tweet => [tweet.url, tweet])).values()
      );

      setSavedTweets(uniqueTweets);
      setError(null); // Clear any previous errors
    } catch (err) {
      console.error('Error loading tweets:', err);
      // Check if we're offline
      if (!navigator.onLine) {
        setError('You are offline. Please check your internet connection and try again.');
      } else {
        setError('Failed to load tweets. Please try again.');
      }
      // Set empty array to prevent undefined errors
      setSavedTweets([]);
    }
  };

  useEffect(() => {
    const loadData = async () => {
      try {
        setIsLoading(true);
        await loadTweets();
      } catch (err) {
        console.error('Error loading data:', err);
        setError('Failed to load data. Please try again.');
        setSavedTweets([]); // Set empty array to prevent undefined errors
      } finally {
        setIsLoading(false);
      }
    };

    loadData();

    // Add offline/online event listeners
    const handleOnline = () => {
      setError(null);
      loadData();
    };

    const handleOffline = () => {
      setError('You are offline. Please check your internet connection and try again.');
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    const handleStorageChange = (changes, area) => {
      if ((area === 'local' || area === 'sync') && changes.tweets) {
        loadTweets();
      }
    };
    chrome.storage?.onChanged?.addListener(handleStorageChange);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      chrome.storage?.onChanged?.removeListener(handleStorageChange);
    };
  }, []);

  useEffect(() => {
    if (isSidePanel || !chrome.sidePanel?.open || !chrome.windows?.getCurrent) return;
    let active = true;
    const updateWindow = () => {
      chrome.windows.getCurrent().then(currentWindow => {
        if (active) setWindowId(currentWindow.id ?? null);
      }).catch(err => {
        console.error('Error finding the current window:', err);
        if (active) setWindowId(null);
      });
    };
    updateWindow();
    window.addEventListener('focus', updateWindow);
    return () => {
      active = false;
      window.removeEventListener('focus', updateWindow);
    };
  }, [isSidePanel]);

  const handleDeleteTweet = async (tweet) => {
    try {
      const statusId = tweet.statusId || tweet.url?.match(/\/status\/(\d+)/)?.[1];
      const matches = item => {
        const url = typeof item === 'string' ? item : item.url;
        const id = typeof item === 'string' ? null : item.statusId;
        return url === tweet.url || (statusId && (id || url?.match(/\/status\/(\d+)/)?.[1]) === statusId);
      };
      // Get current tweets and URLs from both storages
      const [localData, syncData] = await Promise.all([
        chrome.storage.local.get(['tweets', 'tweetUrls', 'removedSavedPosts']),
        chrome.storage.sync.get(['tweets', 'tweetUrls'])
      ]);

      // Parse tweets and URLs from both storages
      const localTweets = localData.tweets ? JSON.parse(localData.tweets) : [];
      const syncTweets = syncData.tweets ? JSON.parse(syncData.tweets) : [];
      const localUrls = localData.tweetUrls ? JSON.parse(localData.tweetUrls) : [];
      const syncUrls = syncData.tweetUrls ? JSON.parse(syncData.tweetUrls) : [];

      // Remove tweet from both arrays
      const updatedLocalTweets = localTweets.filter(t => !matches(t));
      const updatedSyncTweets = syncTweets.filter(t => !matches(t));

      // Remove URL from both arrays
      const updatedLocalUrls = localUrls.filter(url => !matches(url));
      const updatedSyncUrls = syncUrls.filter(url => !matches(url));
      const removedSavedPosts = Array.isArray(localData.removedSavedPosts) ? localData.removedSavedPosts : [];
      const removedKey = statusId || tweet.url;

      const legacyTweets = JSON.parse(localStorage.getItem('tweet-saver--tweets') || '[]');
      const legacyUrls = JSON.parse(localStorage.getItem('tweet-saver--urls') || '[]');
      localStorage.setItem('tweet-saver--tweets', JSON.stringify(legacyTweets.filter(t => !matches(t))));
      localStorage.setItem('tweet-saver--urls', JSON.stringify(legacyUrls.filter(url => !matches(url))));

      // Save back to both storages
      const results = await Promise.allSettled([
        chrome.storage.local.set({
          tweets: JSON.stringify(updatedLocalTweets),
          tweetUrls: JSON.stringify(updatedLocalUrls),
          removedSavedPosts: [...new Set([...removedSavedPosts, removedKey])]
        }),
        chrome.storage.sync.set({
          tweets: JSON.stringify(updatedSyncTweets),
          tweetUrls: JSON.stringify(updatedSyncUrls)
        })
      ]);
      const failure = results.find(result => result.status === 'rejected');
      if (failure) throw failure.reason;

      // Update the UI with combined remaining tweets
      const allTweets = [...updatedLocalTweets, ...updatedSyncTweets];
      const uniqueTweets = Array.from(
        new Map(allTweets.map(t => [t.url, t])).values()
      );
      setSavedTweets(uniqueTweets);
      setError(null); // Clear any previous errors
    } catch (err) {
      console.error('Error deleting tweet:', err);
      if (!navigator.onLine) {
        setError('You are offline. Please check your internet connection and try again.');
      } else {
        setError('Failed to delete tweet. Please try again.');
      }
      await loadTweets();
      throw err;
    }
  };

  const handleRefresh = async () => {
    if (!navigator.onLine) {
      setError('You are offline. Please check your internet connection and try again.');
      return;
    }
    await loadTweets();
  };

  const handleOpenInTab = () => {
    if (chrome.runtime?.id) {
      chrome.tabs.create({
        url: chrome.runtime.getURL('dist/index.html')
      });
      // If we're in the popup, close it
      if (isPopup) {
        window.close();
      }
    }
  };

  const handleOpenSidePanel = () => {
    if (!chrome.sidePanel?.open || !chrome.windows?.getCurrent) {
      setPanelError('Side panel is unavailable in this browser. Use Chrome with side panel support.');
      return;
    }
    if (windowId === null) {
      setPanelError('Unable to find the current window. Please try again.');
      return;
    }
    setPanelError('');
    try {
      chrome.sidePanel.open({ windowId }).then(() => {
        if (isPopup) window.close();
      }).catch(err => {
        console.error('Error opening side panel:', err);
        setPanelError('Could not open the side panel. Please try again or use Open in Tab.');
      });
    } catch (err) {
      console.error('Error opening side panel:', err);
      setPanelError('Could not open the side panel. Please try again or use Open in Tab.');
    }
  };

  const handleToggleExtension = async () => {
    try {
      if (!settings) {
        console.error('Settings not loaded yet');
        return;
      }
  
      const newValue = !settings.enableExtension;
      
      // Update settings through context
      await updateSettings({
        ...settings,
        enableExtension: newValue,
        lastSaved: Date.now()
      });
  
      // Send message to content script using same pattern as other settings
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      const activeTab = tabs[0];
      
      if (activeTab?.url?.includes('x.com')) {
        chrome.tabs.sendMessage(activeTab.id, {
          type: 'SETTING_UPDATED',
          payload: {
            key: 'enableExtension',
            value: newValue,
            notify: settings?.notificationsEnabled ?? true
          }
        }).catch(() => {
          // Ignore errors for inactive tabs
        });
      }
  
      if (settings?.notificationsEnabled) {
        showNotification(
          `Extension ${newValue ? 'enabled' : 'disabled'}`,
          'success'
        );
      }
    } catch (error) {
      console.error('Error toggling extension:', error);
      if (settings?.notificationsEnabled) {
        showNotification('Error toggling extension', 'error');
      }
    }
  };

  if (isLoading || isSettingsLoading) {
    return <div className="loading">Loading...</div>;
  }

  const ActiveComponent = TABS.find(tab => tab.id === activeTab)?.component;

  return (
    <div className="app">
      <header className="app-header">
        <div className="header-content">
          <h1 className="header-brand-title">X Post Saver</h1>
          <div className="header-controls">
            {!isSidePanel && (
              <button className="open-in-tab-button" onClick={handleOpenSidePanel}>
                Open Side Panel
              </button>
            )}
            {isPopup && ( 
              <button className="open-in-tab-button" onClick={handleOpenInTab}>
                Open in Tab<span className="open-in-tab-icon">🔎</span> 
              </button>
            )}
            <div className="extension-toggle">
              <label className="toggle-label" htmlFor="extension-toggle">
                {settings.enableExtension ? 'On' : 'Off'}
              </label>
              <button
                id="extension-toggle"
                className={`toggle-switch ${settings.enableExtension ? 'enabled' : 'disabled'}`}
                onClick={handleToggleExtension}
                aria-label={`Extension is ${settings.enableExtension ? 'enabled' : 'disabled'}`}
                role="switch"
                aria-checked={settings.enableExtension}
              >
                <span className="toggle-track"></span>
                <span className="toggle-thumb"></span>
              </button>
            </div>
          </div>
        </div>
        <nav className="app-tabs">
          {TABS.map(tab => (
            <button
              key={tab.id}
              className={`app-header-tab ${activeTab === tab.id ? 'active' : ''}`}
              onClick={() => setActiveTab(tab.id)}
            >
              <span className="tab-icon">{tab.icon}</span>
              {tab.label}
            </button>
          ))}
        </nav>
      </header>

      {panelError && <div className="error-message" role="alert">{panelError}</div>}
      {(error && (activeTab !== 'about')) && (
        <div className="error-message">
          {error}
        </div>
      )}

      <main className="app-main">
        {ActiveComponent && (
          activeTab === 'tweets' ? (
            <ActiveComponent
              tweets={savedTweets}
              onDeleteTweet={handleDeleteTweet}
              onRefresh={handleRefresh}
              settings={settings}
              error={error}
            />
          ) : activeTab === 'feedArchive' ? (
            <ActiveComponent 
              settings={settings}
            />
          ) : activeTab === 'collections' ? (
            <ActiveComponent
              tweets={savedTweets}
              onUpdateTweet={handleRefresh}
            />
          ) : activeTab === 'about' ? (
            <ActiveComponent />
          ) : (
            <ActiveComponent
              settings={settings}
              onSettingChange={updateSettings}
            />
          )
        )}
      </main>
    </div>
  );
};

export default AppContent;