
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

To keep your saved posts beside X, open the extension popup and select **Open Side Panel**. You can also open it from the full-page dashboard. Resize the panel as needed. The button requires Chrome 116 or later; the popup and options page remain available.

### View History

The View History tab records posts that become visible while browsing X, locally in this browser (not synced). Reload open X tabs after installing or updating the extension so tracking can start. Available author details, post text and image URLs are saved locally; images are loaded from their original hosts when history is displayed. Older entries gain this information when viewed again. Open history from any tab, refresh the list, or clear it without deleting saved posts. Pause history or reply collection separately to reduce tracking; pausing keeps existing entries. "Hide replies" only hides detected replies and is remembered locally. Replies viewed on a post page are grouped under that post when its conversation context can be identified, and can be expanded. X does not expose a reliable reply flag in the page: detection depends on the conversation layout or an English "Replying to" label, so some replies may not be recognized or grouped, and older history has no grouping information until viewed again. Posts without a usable post link cannot be recorded, and existing history from the previous version is imported when you next visit each X or Twitter domain. Visible posts may be recorded again after clearing history.

Use the search icon to search post text, author names, or handles and filter by media type or local viewing date. Matching replies appear with their parent context; the match count excludes context posts. Closing search retains the current criteria. Clearing search and filters does not change the separate "Hide replies" setting.

History shows all identified ways a post was encountered, not just the most recent. "Viewed in home feed" means the post was visible on the Home timeline; "Viewed among replies" means it was visible in the detected conversation after the focal post; and "Viewed on post page" means the focal post was visible on its own status page. "Post link clicked" is recorded separately when the post's own timestamp/permalink is activated with a primary or middle click (including keyboard activation); visibility alone is not a click. Other controls, links and clicks on the post body are not counted as post-link clicks. These signals are best effort: X's layout, language, navigation, and other timelines may prevent identification. Older entries and visits without an identifiable context show "Unknown" until a supported encounter is recorded; past interactions cannot be reconstructed. Pausing history or reply collection also pauses the corresponding interaction tracking.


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

 
