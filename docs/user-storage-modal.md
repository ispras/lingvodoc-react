# User Storage Modal

The **User Storage** modal gives every LingvoDoc user a personal file area: upload files and whole folders, browse them in a table, preview audio and video, download files or folders, rename and move items, remove them safely, and share individual files through public links.

> All screenshots below use synthetic demo users, file names, links and local endpoints. They do not contain production data or credentials.

## Contents

- [Opening the modal](#opening-the-modal)
- [Window layout](#window-layout)
- [Own storage and read-only administrator views](#own-storage-and-read-only-administrator-views)
- [Uploading files and folders](#uploading-files-and-folders)
- [Browsing the table](#browsing-the-table)
- [Selection and the Actions menu](#selection-and-the-actions-menu)
- [File and folder menus](#file-and-folder-menus)
- [Opening and previewing files](#opening-and-previewing-files)
- [Downloading](#downloading)
- [Renaming](#renaming)
- [Moving selected items](#moving-selected-items)
- [Public links](#public-links)
- [Removing selected items](#removing-selected-items)
- [Messages and notifications](#messages-and-notifications)
- [Internationalization](#internationalization)
- [Implementation notes for developers](#implementation-notes-for-developers)

## Opening the modal

Open the user menu in the top navigation bar and choose **My storage**. The modal shows the personal storage of the signed-in user.

![Main view of the User Storage modal](images/user-storage-modal/main-modal.png)

The storage is path-based. A path such as `Audio/session-01.wav` is displayed as the `Audio` folder containing the file `session-01.wav`. Folders are virtual: they appear whenever a file path contains them, and destination folders are created implicitly when an upload, rename or move needs them.

## Window layout

The modal has a large, scrollable content area and keeps its main controls in predictable places:

- **Header** — storage icon, title (`My storage` for your own storage or `User storage: <login> (Read-only)` for another user), and a close button.
- **Top controls** — on your own storage, an orange-tinted upload panel is on the left. On the right are the `Files: N, Folders: M` summary and, for administrators, the `User:` owner selector. The summary shows `Files: 0, Folders: 0` for an empty storage as well.
- **Table** — columns for selection/actions, `Name`, `Size`, and `Last modified at`.
- **Messages** — error, public-link and reassignment notices are pinned to the bottom edge of the modal and do not move when the table scrolls.

## Own storage and read-only administrator views

An administrator can inspect another user's storage by choosing that login in the `User:` selector. The modal then switches to read-only mode:

![Read-only administrator view of another user's storage](images/user-storage-modal/readonly-view.png)

| Feature | Own storage | Read-only administrator view |
| --- | --- | --- |
| Header title | `My storage` | `User storage: <login> (Read-only)` |
| Upload panel | Visible | Hidden |
| Expand/collapse folders | Available | Available |
| Open file / media preview | Available | Available |
| Download selected | Available | Available |
| Get public link | Available | Available |
| Rename | Available | Hidden |
| Move selected / Remove selected | Available | Disabled |

Choosing your own login in `User:` returns to the normal own-storage view. `Files:` and `Folders:` are counted from the storage currently being viewed, so the summary is also accurate in read-only mode.

## Uploading files and folders

The upload panel is shown only for your own storage. It accepts files and directories and uploads them with the `Upload` button.

![Upload panel with files selected](images/user-storage-modal/upload-panel.png)

1. Click `Browse...` and choose `Browse files` or `Browse folder`. Folder selection preserves each file's relative path, so a selected folder structure is recreated in the storage.
2. Selected files are listed in the panel. Only the first five are shown when more than five are selected; the expand button shows `See all N...` and switches to `See less...` when expanded, where `N` is the total number of selected files.
3. Click `Upload`. The button is disabled when no files are selected and shows progress directly on the button as `Uploading k %` while the upload is running.
4. Files are sent in batches to avoid overloading the server on large folder uploads (at most 20 files or 64 MB per batch). The list refreshes after the upload finishes.
5. On success, the selected list is cleared and a success notification is shown. If a batch fails, already uploaded batches stay in the storage, the remaining files stay selected, and an error message is displayed at the bottom of the modal.

The `Browse...` menu and file inputs can be used repeatedly, including selecting the same file or folder again.

## Browsing the table

The table shows the storage tree in a flat table with indentation:

- Folder names are bold blue links. Nested files are displayed in italic green so their position inside a folder is easy to see.
- A folder can be expanded or collapsed by clicking its folder icon.
- The button in front of the `Name` column header expands or collapses **all** folders at once. It is disabled when the storage has no folders.
- The table header is sticky: while the modal content scrolls, the header remains at the top of the content area instead of scrolling out of view.
- `Size` is formatted with B/KB/MB/GB/TB units; `Last modified at` is formatted as a local date and time.

## Selection and the Actions menu

Every row has a checkbox. Selecting a folder selects all entries inside it recursively; a partially selected folder shows an indeterminate state. Selecting both a folder and one of its children does not cause double processing — actions that operate on a set of entries use the top-level selected items.

The leftmost column header contains the **Actions** button (three horizontal lines). Its menu contains:

- `Select/deselect all`
- `Download selected (N)`
- `Move selected (N)`
- `Remove selected (N)`

`N` is the number of currently selected entries, including descendants selected through a folder. In the screenshot below, selecting the `Audio` folder selects its folder, nested folder and files, plus `README.txt` is selected separately, so the counts show `7`.

![Actions menu with selected entries](images/user-storage-modal/actions-menu.png)

`Download selected` downloads each top-level selected item; a folder is downloaded as a ZIP archive. `Move selected` and `Remove selected` are disabled in read-only mode and while another operation is in progress. Selection checkboxes are also disabled while a destructive dialog is open. There are no separate action buttons above the table: all bulk tools live in this menu.

## File and folder menus

Clicking a file or folder name opens its context menu.

- **File menu:** `Open`, `Rename` (own storage only), and `Get public link`.
- **Folder menu:** `Rename` (own storage only). In read-only mode a folder is a plain label and has no menu.

Menus are positioned relative to their row. If there is not enough room below the row for the full menu, the menu opens upward so it stays inside the visible modal area:

![File menu opened upward near the bottom of the table](images/user-storage-modal/file-menu.png)

## Opening and previewing files

Choosing `Open` in a file menu behaves according to the file type:

- **Audio files** (`.aac`, `.flac`, `.m4a`, `.mp3`, `.oga`, `.ogg`, `.opus`, `.wav`, `.weba`) and **video files** (`.avi`, `.m4v`, `.mkv`, `.mov`, `.mp4`, `.ogv`, `.webm`) open an in-modal preview with a native `<audio>` or `<video>` player. The preview has its own `Download` and `Close` buttons.
- If the browser cannot play the file, the preview shows the message `Cannot play this file in the browser` and keeps the `Download` button available.
- **Other files** are opened in a new browser tab using an inline URL. Content types that could execute active content in the browser (for example HTML, JavaScript, SVG or XML) are served as downloads rather than rendered inline for safety.

![Audio preview dialog](images/user-storage-modal/media-preview.png)

The media endpoint supports HTTP range requests, so seeking in players works without downloading the entire file first. Opening a file inside a folder uses the same file name and server-side path.

## Downloading

Downloading is available in several places:

- Select one or more rows and choose **Actions → Download selected (N)**.
- Open an audio/video preview and click **Download**.
- Open the public-link banner and use its **Download** link.

A selected folder is packaged by the server as `<folder-name>.zip`. Files are downloaded one after another so the browser is not overwhelmed by many simultaneous downloads. Downloads use a non-renderable MIME type (`application/x-download`) and blob download links, which prevents Firefox from opening PDFs in new tabs while keeping normal saves in Chrome and other browsers.

## Renaming

`Rename` in a file or folder menu opens a small confirmation dialog:

![Rename dialog](images/user-storage-modal/rename-dialog.png)

- The dialog shows the full current path above the input.
- Only the base name is edited; the parent directory is preserved.
- `Save` is disabled while the value is empty or unchanged.
- `Enter` saves and `Escape` cancels (the same keyboard shortcuts work in the other modal dialogs).
- The server checks that the new path does not conflict with an existing file or folder and rejects invalid names. A folder rename applies to its whole subtree.
- Renaming a file or folder also updates any public links pointing to that file or to files inside that folder, so existing public URLs continue to work. The public-link banner, if visible, updates its displayed path.
- On success the modal refreshes the table. On failure the dialog stays open and shows the server error.

## Moving selected items

Select items in the table and choose **Actions → Move selected (N)** to open the move dialog.

![Move dialog with a folder selected](images/user-storage-modal/move-dialog.png)

The dialog shows:

- **Items to move** — a vertical list of the actually moved top-level entries with their full paths. Nested entries inside a selected folder are not listed separately because they move with the folder.
- **Files only** — when enabled, selected folders are not moved as folders; instead all files inside them are collected recursively and listed individually (flattened into the destination). If no files are found, the dialog shows `No files` and the `Move` button is disabled.
- **Public links** — if any moved file (or any file inside a moved folder) has a public link, a warning box lists those links and shows the `Reassign public links to the new location` toggle, enabled by default.
- **Destination folder** — prefilled with the common parent directory of the selected items. You can type any path; leading and trailing slashes are ignored, and an empty value means the storage root. Missing destination folders are created automatically.

![Move dialog with Files only enabled](images/user-storage-modal/move-dialog-files-only.png)

Validation and safety rules:

- A folder cannot be moved into itself.
- Destination conflicts (an existing file or folder with the same resulting path) are rejected before anything is moved.
- Nested selections are collapsed to their top-level entry so nothing is moved twice.
- If reassigning public links fails, the move is not performed and the error is shown; link-index changes are rolled back on failure. On success, the modal shows a `Public links reassigned` message with the new URLs and refreshes the table.
- If `Reassign public links to the new location` is turned off, the link mapping is left untouched, so links continue to point at the old location and may stop working for the moved file. The dialog clears any stale public-link banner for the moved files in that case.
- If a media preview is open for a moved file, the preview closes after the move.
- `Cancel` closes the dialog without changing anything; `Enter` submits when the move is valid.

## Public links

`Get public link` is available from the file menu for your own and for read-only storages. Public links can be created for **files only**, not for folders.

- The first request creates a link; asking again for the same file reuses the existing link instead of generating a duplicate.
- The link is copied to the clipboard when clipboard access is available, and a green banner appears at the bottom of the modal with the file path, the URL, a `Copy link` button and a `Download` link.
- The URL uses a signed token that is verified by the server; the server resolves the token to the file's current location.
- Renaming or moving a file (with reassignment enabled) keeps the same public URL working because the link index is updated to the new path. A link can also point to a file inside a folder that was renamed or moved.
- When a file is deleted, or when a folder containing linked files is deleted, the corresponding public-link entries are removed. The public URL then stops resolving.
- Opening the link serves the file inline when the browser can display it safely; adding `download=1` forces a file download. Active content types are never rendered inline.

![Public link banner pinned to the bottom of the modal](images/user-storage-modal/public-link.png)

## Removing selected items

Select one or more files/folders and choose **Actions → Remove selected (N)**. Removal is confirmed in a separate modal window:

![Remove selected confirmation dialog](images/user-storage-modal/remove-confirmation.png)

- The dialog states how many files will be deleted, counting files inside selected folders as well.
- You must type the exact confirmation phrase `I agree to delete N file(s)` to enable the `Delete` button. The phrase uses the singular `file` for one file and `files` for any other count.
- `Enter` confirms when the phrase matches; `Escape` cancels. The dialog cannot be dismissed while deletion is in progress.
- The server removes public-link entries for the deleted files and for files inside deleted folders before deleting the stored objects. If writing the link index fails, deletion is not performed; if deleting objects fails, the link index is restored.
- Path cleanup is prefix-safe: deleting `dir` does not remove links for `dir2/...`.
- After success, the table refreshes, a `Remove successful` notification is shown, and a public-link banner for a deleted file is cleared.

## Messages and notifications

Errors and public-link notices are shown as a vertical stack pinned to the **bottom edge of the modal window**, not to the end of the table:

- Error messages are red and dismissible.
- The public-link banner is green and includes `Copy link` and `Download`.
- The `Public links reassigned` notice is green and lists each reassigned file with its new link.
- Multiple messages stack vertically with a small gap; each has its own close control.
- Because the container is positioned against the modal viewport, messages stay in place while the table scrolls behind them.

Short success confirmations (for example `Upload successful`, `Rename successful`, `Move successful`, `Remove successful`, and `Public link copied to clipboard`) are also emitted as application notifications.

## Internationalization

All user-facing strings in the modal go through `getTranslation` and are listed in `src/api/i18n.js`. New UI strings should be added there without reordering existing entries, because the translation list is mapped by position. Server-side error messages are displayed as returned by the API, while client success messages are localized keys.

## Implementation notes for developers

- **Frontend**
  - `src/components/UserStorageModal/index.js` — modal UI and state.
  - `src/components/UserStorageModal/styles.scss` — sticky table header and shared styling for the Actions/expand buttons.
  - `src/utils/userStorage.js` — media type detection, formatting, download helper and URL builders.
  - `src/backend/index.js` — GraphQL documents for user storage queries and mutations.
  - `src/api/i18n.js` — translation string list.
- **Backend**
  - `lingvodoc/schema/gql_userstorage.py` — GraphQL query and mutation resolvers.
  - `lingvodoc/utils/user_storage.py` — storage operations, validation, public-link resolution and link index updates.
  - `lingvodoc/views/v2/user_storage.py` — authenticated download endpoint and signed public-link endpoint.
- **Data flow**
  - The table is loaded with the `user_storage` query and refreshed after upload, rename, move and removal.
  - Bulk download, rename, move and removal use the same server-side path model; move and rename update the public-link index before touching objects and roll it back if an operation fails.
  - The public-link token is verified by the server and resolved through the per-user link index, which is how the same link survives rename/move and stops working after deletion.
  - File responses support byte ranges (`206 Partial Content`) for media playback; folder downloads are streamed as ZIP archives; non-inline downloads use `Content-Type: application/x-download` to behave consistently in Firefox and Chrome.
  - Administrator read access to another user's storage is checked server-side; read-only mode in the UI hides or disables mutating controls.
  - Deployment credentials and storage endpoint configuration are server-side settings and are intentionally not part of this documentation.
