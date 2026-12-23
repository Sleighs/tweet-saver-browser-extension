# X Post Saver frontend

This React and Vite application provides the browser extension's popup, side panel, and full-page interface. It displays saved posts and locally collected view history, and provides search, history controls, settings, and extension information. The extension's background and content scripts live in the sibling `extension` directory.

## Build

Use Node.js 20 or later and npm. From the repository root:

```sh
cd extension-front-end
npm ci
npm run build
```

Vite writes the production frontend directly to `../extension/dist`; no copying is necessary. **The build empties that directory first**, so preserve any changes there before building. The extension manifest uses `dist/index.html` for its popup and options page.

## Load or update the extension

1. Open `chrome://extensions` in Chrome and enable **Developer mode**.
2. Select **Load unpacked** and choose the repository's `extension` directory, which contains `manifest.json` (not `extension/dist`).
3. If the extension is already loaded, click its **Reload** button after each build.
4. Open the extension popup and select **Open Side Panel** to browse alongside X, or use **Open in Tab** for the full-page interface. The full-page interface also offers **Open Side Panel**. Opening the panel from the button requires Chrome 116 or later. Reload existing X tabs after installing or updating so the content scripts can run.

## Development and tests

From `extension-front-end`:

```sh
npm run dev    # Start the Vite development server
npm test       # Run the frontend tests
npm run lint   # Run ESLint
```

The development server is useful for frontend work, but browser extension APIs and content scripts require the built application to be loaded as an extension.

## Selecting posts

In Saved Posts or View History, choose **Select posts** to select individual posts or all currently visible cards. Expand replies to include them in Select all visible; visible thread context is included, but placeholders are not. Selections persist when search, filters, or collapsed replies hide posts, and the hidden count is shown. Bookmark selected saves posts to Saved Posts (already-saved posts are left unchanged). Removing selected history entries does not delete saved posts. Removals require confirmation; failed operations remain selected for retry.
