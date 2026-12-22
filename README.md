
# X Post Saver

X Post Saver is a browser extension that allows you to easily save X posts for later reference. It seamlessly integrates with X's interface to provide a smooth user experience for saving and managing posts.

![X Post Saver Screenshot](.\resources\x-post-saver-web-store1.png)

## Features

- 🔄 Save X posts with one click
- 🌓 Supports both light and dark themes
- 💾 Local storage with browser sync
- 🔍 Quick access to saved posts
- 🎨 Seamless integration with X's UI
- 🔄 X Account switching support


## Usage

1. Navigate to X (X.com)
2. Click the save icon next to any post bookmark button on the bottom right to save the post
3. Access your saved posts through the extension popup
4. Manage your saved posts in the dashboard

### View History

The View History tab records posts that become visible while browsing X, locally in this browser (not synced). Open it from any tab, refresh the list, or clear it without deleting saved posts. "Ignore replies" only hides detected replies and is remembered locally. X does not expose a reliable reply flag in the page: detection currently depends on an English "Replying to" label, so some replies may remain visible. Posts without a usable post link cannot be recorded, and existing history from the previous version is imported when you next visit each X or Twitter domain. Visible posts may be recorded again after clearing history.


## Installation

### Download Option 1 - Install from Chrome Web Store
(First release coming soon)

### Download Option 2 - Manual Install
1. Download the zip at [v1.0.25 link](https://drive.google.com/file/d/1FnbfEaSXtCh5PlvZsv4WhuJ82riq-ohe/view?usp=sharing)
2. Unzip
3. Load the extension in Chrome:
   - Open Chrome and navigate to `chrome://extensions/`
   - Enable "Developer mode" in the top right
   - Click "Load unpacked" and select the unzipped folder

<!-- ### Download Option 3
1. Clone this repository:
```bash
git clone https://github.com/sleighs/tweet-saver-browser-extension/extension
```

2. Load the extension in Chrome:
   - Open Chrome and navigate to `chrome://extensions/`
   - Enable "Developer mode" in the top right
   - Click "Load unpacked" and select the `extension` directory -->

## Configuration

The extension can be configured through the options page:

- Enable/disable the extension
- Choose icon type
- Choose whether the save and open-in-new-tab buttons appear only on hover (they remain visible on touch devices)
- Enable/disable notifications for saving/unsaving posts
- Delete all saved posts
- Export saved post data (text or JSON)

## Roadmap

- [ ] Cloud storage integration
- [ ] Post organization with tags
- [ ] Custom JavaScript
- [ ] Batch operations
- [ ] API access
- [ ] Auto post saving

## Support

For support or to ask any questions please email swrightdev@gmail.com

## Acknowledgments

- X for their platform
- Special thanks to the contributors and users of X Post Saver

 
