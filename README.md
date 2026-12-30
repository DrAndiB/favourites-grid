# Favourites Grid

A Firefox add-on, made for Android: your favourite sites as a grid with a search field on top, one tap away on every page.

Firefox for Android doesn't let add-ons change the address bar or the new tab page. So this one puts a small grid button on web pages instead. Tap it and your favourites open over the page. You can also open them from the Firefox menu under **Extensions**.

Firefox's own start page can't show the button. There, go to **Extensions → Favourites Grid → Settings** in the menu, which opens the grid as a tab.

- Tap a favourite to open it, or type to search or go to an address. Typing also filters your favourites.
- **Add** saves the page you're on.
- **Edit** lets you drag icons around, rename and remove them.
- Drag the grid button to wherever it's out of your way.
- Settings: hide the button, open in a new tab, 4 to 6 icons per row, search engine, paste or copy your whole list.
- English and German, light and dark.

## Install on Android

1. Download the `.xpi` file from [Releases](../../releases).
2. In Firefox, open **Settings → About Firefox** and tap the logo five times.
3. Go back to **Settings**, tap **Install extension from file** and pick the file.

To update, install the newer file the same way. Your favourites stay.

## Privacy

Favourites are stored in Firefox on your device. The add-on sends nothing to its author. It needs access to all sites to show its button there, and it contacts a favourite's own site once to fetch its icon. Web pages can't read your favourites.

## Build

Every push to `main` runs the tests and packages the add-on. Firefox only installs add-ons signed by Mozilla, so the workflow also signs new versions and publishes them under Releases. It needs two repository secrets, taken from your [Mozilla add-on API keys](https://addons.mozilla.org/developers/addon/api/key/):

| Secret | Value |
| --- | --- |
| `AMO_JWT_ISSUER` | JWT issuer |
| `AMO_JWT_SECRET` | JWT secret |

For a new release, raise `version` in `addon/manifest.json` and push.
