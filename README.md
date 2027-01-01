# Conversational Journal for Obsidian

[**Download 0.1.0 for Windows and Android**](https://github.com/anshbansal/conversational-obsidian-journal-plugin/releases/download/0.1.0/conversational-journal.zip) · [Release notes](https://github.com/anshbansal/conversational-obsidian-journal-plugin/releases/tag/0.1.0) · Obsidian 1.8.7 or newer

Start with a **disposable test vault**. You can write, read, rotate suggestions and export without an internet connection or API key. Claude is optional and off by default. The plugin has no telemetry, hosted backend or sync service.

![Conversation with two synthetic journal entries](screenshots/conversation.png)

[See the narrow layout](screenshots/narrow.png)

## Install and update

Download **conversational-journal.zip** from the [latest release](https://github.com/anshbansal/conversational-obsidian-journal-plugin/releases/latest). It contains the ready-to-copy folder. The GitHub source archives are for development. No build tools or API key are needed to start writing.

1. Create a test vault in Obsidian, then close it while copying files.
2. **Windows** — In File Explorer open the vault folder and enable hidden items if necessary. Extract the ZIP into `<test-vault>/.obsidian/plugins/`. The ZIP already contains the plugin folder.
3. **Android** — Use a vault in shared device storage accessible to Obsidian and your file manager. Enable **Show hidden files**, transfer the ZIP, extract it, then move the enclosed folder into the same relative plugins directory. Create `plugins` if needed. If your file manager hides dot folders, try USB file transfer from Windows.
4. Check that `<test-vault>/.obsidian/plugins/conversational-journal/` directly contains `manifest.json`, `main.js` and `styles.css`. Avoid a second nested folder.
5. Reopen the vault. In **Settings → Community plugins**, allow community plugins in this test vault and enable **Conversational Journal**. Name this device, for example *Desk* or *Pocket*. Personal opens automatically. Dismissing setup is safe. Run **New entry** to bring it back.
6. To update, finish any pending saves, back up the test vault, disable the plugin and replace just those three files. Re-enable it. Keep `Journals/`, `Journal Exports/` and Obsidian’s local app storage intact. Clearing app data or moving to a new vault identity can lose drafts, local AI consent, preferences and the writer identity. A fresh installation starts a new writer. Session keys expire on reload.

## Write and revisit

Use the book-heart ribbon button or search for **Conversational Journal** in the command palette.

| Command | Result |
| --- | --- |
| New entry | Search by journal, most recent first. With one journal the chat opens immediately. |
| Resume last journal | Focus the current journal’s composer in the reusable tab. |
| Create journal | Make a separate journal such as Work. Names become folder names. |
| Generate questions | Ask the selected provider for a fresh batch in the current journal on its designated device. |
| Pause or resume reminders | Toggle the current journal on this installation. |
| Export my thoughts | Open a new Markdown file containing only the current journal’s user messages. |

The top bar switches journals, creates one, opens the latest Markdown log, pauses reminders and opens journal settings. **Open note** on an entry goes to its own log. Use the gear to change purpose, instructions and custom prompts. The same controls are available under the plugin’s settings tab.

Type normally, including Markdown and newlines. Use **Save entry** or Ctrl/Cmd+Enter. The composer keeps separate local drafts. Refresh cycles the suggestion without contacting Claude. Dismiss it with × for free writing. **Show a question** restores prompts. On a failed write the pending draft stays read-only until **Retry save** completes the same transaction. You can still select and copy its contents. Only the answered suggestion enters the conversation.

## Optional Claude setup

1. Open the gear for Personal. Set its purpose and instructions. Add local prompts one per line if desired. These prompts are shared in the journal folder.
2. Read the data disclosure. Check **Enable AI** on each device and journal where you want to make requests. On one installation, typically Windows, check **Generate batches on this device**. The selected writer ID syncs per journal. To change generators, let the devices sync, select the new one and sync again. Keep AI off on a phone if it should only use cached questions.
3. Enter a workspace-scoped Anthropic developer API key from [Claude Console](https://platform.claude.com/). Consumer sessions and subscription tokens are unsupported. The default model is `claude-haiku-5-5`. You may choose another Claude Messages model supporting structured JSON. The key and model serve opted-in journals on this installation. Requests can incur charges.
4. By default the key lives only in memory. Where available, you can choose [Obsidian secret storage](https://docs.obsidian.md/plugins/guides/secret-storage) for persistence on that device and vault. Other installed plugins can access its secrets. Use only trusted plugins. **Forget API key** clears the plugin’s credential. No key goes into data.json, messages, batches, logs or builds.
5. Save settings. With a key and consent the generator requests the initial 20 questions even for an empty journal. Later it checks at activation, foreground return and approximately every minute while visible. On a new local day it regenerates if it sees new user entries within 72 hours. Automatic attempts are limited to once per journal per local day. A manual retry is available after a one-minute failure cooldown. Requests run one at a time. Expired batches fall back to custom or built-in questions. Each valid batch lasts seven days.

**Generation** sends only this purpose, instructions, up to 24 complete user messages from the past 72 hours within 12,000 UTF-16 code units, and up to 20 recent short questions. Oversized messages are skipped. No paths, device labels, drafts, unrelated notes or other journals are included. Generated prompts prefer the current time band and avoid recently answered questions. Invalid output, connection failures and rate limits leave earlier valid batches intact.

**Explore this further** on a saved user message sends only that answer, its linked question if present, and journal instructions. Claude is asked for one gentle follow-up. Use **Answer** on a follow-up to reply to it. Responses are rendered as text. There are no provider tools or file actions. Saving, refreshing, dismissing and reminders do not call the model. The automatic batch schedule runs independently.

## Pair two test vaults

1. Set up Windows first. Create Personal and Work with distinct synthetic topics. Set up [Syncthing](https://syncthing.net/) on Windows and a compatible client such as Syncthing-Fork on Android. Exchange device IDs and accept the pairing.
2. Share **only** `<windows-test-vault>/Journals/` as a send-and-receive folder. Accept it on Android at `<android-test-vault>/Journals/`. Ensure JSON files and subfolders are included. Let the folder arrive before enabling the Android plugin to avoid competing initial settings. Give the phone its own device name.
3. Leave `.obsidian/`, app profiles, local storage and `Journal Exports/` outside that share. Install the plugin separately on each device. Both peers need to be reachable at the same time to exchange changes. Either can write independently while disconnected.
4. Wait for settings to propagate before editing them on the other device. Daily logs are per writer. Shared configuration is a single file per journal, so simultaneous changes can cause sync conflicts. Keep separate backups. Entries, labels and questions are readable files, including potentially sensitive prompts. Share only with trusted devices.

## Reminders and Android links

The plugin checks while Obsidian is active. By default a journal becomes due 30 minutes after its latest user entry on the replying device, or 40 minutes on another device. No reminder is due before a first entry. Default local quiet hours are 22:00–08:00. Use the gear to adjust the interval, pause, or set equal times to disable quiet hours. One in-app reminder per journal per latest reply is allowed. A newer synced reply clears a stale notice. Offline peers can occasionally duplicate a reminder.

Use **Copy reminder link** in the journal gear on the destination device. For example, a calendar reminder on Android can include [Open Personal](obsidian://conversational-journal?vault=Test-Phone&journal=Personal) in its description. Tap it at the scheduled time or use an Android automation with an Open URL action. The literal example is `obsidian://conversational-journal?vault=Test-Phone&journal=Personal`. Use the vault name on that device. The handler accepts only existing journal names and only navigates.

Plugin timers cannot guarantee notifications when Obsidian is closed, suspended or in the background. An external schedule can still fire after a recent reply. There is no companion app or inline notification reply.

## Data and recovery

| Location | Contents |
| --- | --- |
| `Journals/Devices/<writer-id>.json` | Friendly label per random 128-bit writer. Renaming updates displayed history. A short ID distinguishes duplicate labels. |
| `Journals/Personal/journal.json` | Purpose, AI instructions, custom questions, designated generator ID. |
| `Journals/Personal/Entries/2027/01/2027-01-01.<writer-id>.md` | One daily log per journal, local date at creation and writer. |
| `Journals/Personal/Questions/<batch-id>.json` | One immutable batch with creation and expiry UTC, seen user IDs, question IDs, bands and text. |
| `Journal Exports/` | Fresh uniquely named Markdown exports. Verbatim user bodies separated by two line feeds. Existing files are never replaced. |
| Vault-scoped Obsidian local storage | Active device identity, model, journal choice, drafts, pending transactions, local consent, attempt times and reminder preferences. |

Logs use an ordinary level-two heading and a `<!-- cj1 {…} -->` metadata line with message ID, UTC timestamp, writer, role and optional parent or prompt ID. A blank line starts an indented literal body. Each original LF starts another line with exactly four added spaces, including empty lines. A backslash becomes two backslashes and a carriage return becomes the two characters `\r`. Remove one four-space prefix per line, join with LF and reverse both escapes in one pass. The unindented `<!-- /cj1 -->` ends the record. Headings, Unicode, code fences and delimiter-like text inside a body cannot close a record. Avoid formatters that trim indentation or rewrite log files.

The reader reloads on startup and vault changes. It deduplicates IDs, orders by UTC and ID and visits reply parents first. The latest user message determines reminder ownership. The plugin serializes writes and retries with stable IDs. Keep each installation’s own writer identity private to its app profile. The identifiers embedded in logs are references, not credentials.

## Rebuild and run tests

Use Node 22 and npm 10. From a fresh checkout, run these commands in PowerShell.

```powershell
npm.cmd ci
npm.cmd test
npm.cmd run typecheck
npm.cmd run build
npm.cmd run smoke
```

`npm.cmd run verify` combines tests, type checking, production bundling, ZIP verification, package tests and the Windows smoke test. The build recreates `dist/conversational-journal/` and `dist/conversational-journal.zip`. Only the Obsidian host API is external. The smoke test uses Playwright with an installed Windows Obsidian executable, optional `OBSIDIAN_EXE` override, isolated profiles and synthetic vaults under `.sandbox/`. It unpacks the ZIP into each vault, runs without a dev server, and exchanges journal files by local copying. Each run leaves its own screenshots and disposable profiles there. Close these test processes before removing old run directories.

**Live check** — Run `npm.cmd run live` in an interactive terminal. It prompts without echo for a locally entered developer key, sends one billable synthetic basil entry, prints the questions and checks for 20 distinct questions including a reference to basil. Enter an empty line to cancel. Optional `CLAUDE_MODEL` overrides the test model. This script never reads vault files.

### Results on 1 January 2027

A clean lockfile install and repeat build produced the same ZIP, SHA-256 `b9a2b5b4c44e967b380e70403c12b42b95ad99f019d290dd34f8ab26a96e01fd`.

- **Passed** — Node 22.24.0, npm 10.9.9, strict TypeScript against Obsidian API 1.16.0, 10 core tests and 4 tests of the actual zipped module. Checked serialization, retry after a lost acknowledgement, reminder timing, isolation, request contents, malformed output, failure preservation, single-flight generation, consent, link validation and stale reminder removal.
- **Passed on Windows** — Installed Obsidian 1.12.7 desktop executable, two isolated test profiles, real plugin startup, journal switching, drafts and question selection, dismiss, save, restart, external file detection, duplicate-free merge, device rename and exact thoughts-only export. Verified controls fit a 320 × 350 desktop pane. The second profile used a synthetic cached batch. File exchange was simulated.
- **Pending** — Android installation, physical soft keyboard, OS-level link dispatch, background behavior, real Syncthing transport and live Anthropic personalization. The provider and URI handler were exercised with test doubles.

### Manual two-device checklist

- [ ] Use Personal for balcony basil and Work for a fictional product launch. Enable AI only on Windows Personal. Verify empty-journal generation, add a basil entry and manually regenerate. Inspect questions for basil and absence of the launch. Refresh several times and confirm no extra requests.
- [ ] Sync questions to Android. Confirm Personal and Work drafts survive switching and dismissing. In portrait and landscape, open the keyboard, type multiline Unicode and confirm the composer and Save button stay reachable.
- [ ] Disconnect the peers. Answer a cached question on Android. Dismiss the suggestion and write freely on Windows. Restart both offline and confirm each local message persisted.
- [ ] Reconnect, allow sync and confirm each message appears exactly once on both devices. Rename a device and verify earlier entries. Export twice, edit the first export and confirm it is preserved. Check that assistant text is excluded.
- [ ] Tap a copied reminder link while Obsidian is closed. Confirm it opens just that journal. Try a nonexistent destination, verify no writes, then test pause, quiet hours and stale reminder clearing.
- [ ] On a saved synthetic entry, select **Explore this further**. Confirm one follow-up appears and answering it preserves the link.

## Troubleshooting

- **Plugin missing** — Check the three files are directly under the plugin ID, show hidden folders, enable community plugins, check the minimum app version and restart Obsidian.
- **No new AI prompts** — Confirm journal consent, selected generator, a valid workspace key, quota, supported model and connectivity. Re-enter a session key after reload. Wait a minute after an error and try **Generate questions**. A daily automatic attempt can already have run.
- **Save failed** — Keep the draft open, check disk space and write access to the test vault, then choose **Retry save**. If local app storage is full, copy the text somewhere safe before closing.
- **History missing** — Confirm both clients are reachable, sharing the correct folder with JSON included and clocks set correctly. Inspect conflicts and restore a backup of damaged records. Malformed records and batches are skipped. Avoid copying one app profile onto the other.
- **No reminder** — Check the last replying writer, interval, quiet hours and pause. Return to the foreground. An already dismissed reminder waits for a new entry.

Implementation references include the [official sample](https://github.com/obsidianmd/obsidian-sample-plugin), [public API types](https://github.com/obsidianmd/obsidian-api), [Claude models](https://platform.claude.com/docs/en/models/overview), [Messages API](https://platform.claude.com/docs/en/api/messages/create) and [structured output format](https://platform.claude.com/docs/en/build-with-claude/structured-outputs).
