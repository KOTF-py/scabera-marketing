# Scabera Marketing 0.6.2

Chat about an idea, combine skills into a project and decide which draft to keep. This repository builds one desktop application. You supply local models or sign in to a supported provider through its own client.

## Personal use

The Scabera Personal Use License 1.0 covers the original materials for individual, noncommercial use. You may study, build, run and privately modify them. Section 4 covers sharing, including rights granted through a hosting platform. For professional, client, organizational or revenue-generating work, obtain a separate written license from reda@scabera.com.

Read `LICENSE` in the source or `LICENSE-Scabera` beside the packaged documents. **About & license** shows the terms offline. `SOURCE-SCOPE.md` maps the source. `THIRD_PARTY_NOTICES.md` lists materials with their own terms.

## Start on Windows

Use Windows x64, Node.js 24 and npm. From Command Prompt in the folder containing `package.json`, run each line in order.

```bat
npm ci
npm run build
npm start
```

You can launch the window before setting up a model. Run `npm start` to reopen it. Repeat the install and build after updating the source. If the Electron runtime is missing, run `node node_modules/electron/install.js` and try again. The initial install can download dependencies and Electron.

## Connect a model

Start a trusted local server in Ollama or LM Studio with a model available. In the app, open the model picker with Ctrl+M and select the model.

For direct GGUF loading on Windows, install Unsloth Studio’s llama.cpp runtime. Open the **Unsloth Studio** section and use **Load** beside a local file. You can leave the Studio window closed. The app looks in the installation folder. A generic `llama-server` on your PATH is insufficient.

For guided setup, open **Model setup** in the model picker. After connecting a model, return to your original draft.

During a request, the activity view distinguishes waiting in line, waiting for the local server and receiving text. Some providers also signal processing before returning visible text. The timer measures elapsed time. You can stop a run at any point.

Check the server’s own logging and forwarding settings before sharing private text. A local endpoint can still send data elsewhere. See `docs/MAC.md` in the source for experimental Mac builds.

## Cloud providers

Open **Models & usage** and choose **Show cloud providers**. The first step only reveals the available connections. Install and sign in to the provider’s own command-line client, then restart Scabera if you installed it while Scabera was running. Keep credentials in the official client.

| Model picker | Required client | Usage information |
| --- | --- | --- |
| ChatGPT | Codex with ChatGPT sign-in | Account limits reported by Codex. |
| Claude | Claude Code with an eligible plan, configured API key or supported provider | Check the billing label. Plan percentages appear when reported with replies. **Check sign-in** checks the account. **Open Claude usage** opens the browser account, which may differ. |
| Gemini | Antigravity CLI | Usage windows reported by Antigravity, which can include its partner models. |
| Mistral | Mistral Vibe with its ACP executable | Vibe does not report plan limits to this connector. |

Select **Check** or **Check sign-in** for one provider. **Check all** includes all installed clients when cloud is enabled. Checks may contact the provider to read account, model and usage information. They send no chat prompt. For supported clients, usage refreshes while the picker is open and after a reply. Claude readings with a reset time can survive a restart until they expire. The local profile stores these percentages, labels, observation and reset times and a hash to match the verified account. The backup excludes this cache.

Model access, billing and records depend on each client, provider and plan. A web subscription does not guarantee access through its client. Check the client’s account, credit settings, enabled extensions and configured tools before use. Scabera requests text replies and declines tool approval requests. The client runs as your OS user and may maintain its own logs.

Check the destination before pressing Send or Enter in chat. Chat and single-step projects send directly. Multi-step projects with a cloud model show the full sequence before they start. A workflow sends the brief, attachment text, brand profile, skill instructions and earlier outputs to the model for that step. A later cloud step can therefore receive text written locally. Cancel the multi-step review to change a selection. Scabera never switches a failed local request to a cloud provider.

Choose **Use local only** in the picker to hide cloud connections again. This resets cloud assignments in unsent workflows. Each new app session starts in local mode.

## Design a post

Choose **Design** in Studio. Add your notes, choose a model and send the brief. You can also choose **Create design** on a reply or step output. Edit the headline, supporting copy, brand and call to action. Choose a palette and layout or add a photo from your computer.

**Ask for changes** puts the copy in the message box. Add your request and check the selected model before sending. Your photo stays in the design. **Use this copy** applies the reply to the preview. You can undo that replacement.

**Save version** keeps the design and any imported photo in this project. Save before quitting. Backups include saved versions. Approving a text draft does not approve the design. **Export PNG** writes a separate image file outside protected history.

## From brief to approval

- **Chat.** Type a question in Studio with no skills selected and press Enter. Shift+Enter starts a new line. Select the sun or moon to change the theme.
- **Project.** Choose **Run project** for a draft. For a sequence of steps, choose **Add skill** or press Ctrl+K. Pick the skills in order, review the model assigned to each and press Ctrl+Enter. The library has 72 workflows. Its instructions, sources and licenses live in `skills/`.
- **Review.** Open a step under **Agent activity** to inspect its input and output. Later steps receive up to the first 6,000 characters from each earlier draft. Check promises, figures and dates against your original brief.
- **Revise.** Choose **Discuss draft** to ask for a change. **Review as draft** brings a suggestion into the editor. Cancel to leave the saved version untouched. **Save draft** creates a version and clears any prior approval.
- **Approve.** The app records the decision on your computer. It does not publish, send anything to customers or verify the identity of a reviewer.

### What follows you into chat

A conversation uses the brand profile from its first message or project launch. Context includes up to eight recent completed exchanges within a text budget. A project discussion also includes the brief and up to 12,000 characters of the latest saved draft. **Context off** omits those items. The original brand profile still applies. Attachments put their text in the message.

## History and backups

Use separate operating system accounts for separate people. Your Windows account or Mac login Keychain protects the key for saved text, brand profiles, versions and traces. Identifiers, dates, model names, state and some preferences stay visible. Clipboard copies and exported text are outside this protection.

An older `history.sqlite` can remain as an unencrypted recovery copy after migration. Keep it private. Never replace or delete `history.key` to troubleshoot startup. Deleting a project leaves previous backups and recovery copies intact.

Save your work, open **History & backups** and choose a private folder on a local disk. A backup includes all brands, the current protected database, `history.key` and a checksum manifest. It also includes minimal `Local State` key settings on Windows. The Mac Keychain entry stays on the Mac. Unsaved text, earlier recovery files, exports and model files are excluded.

### Restore on Windows

Use a trusted backup, the same computer, operating system, user account and application. Checksums detect accidental damage. Backups cannot move across platforms. For Mac recovery, see `docs/MAC.md` in the source.

Quit the app. In the prepared source folder, replace these example paths with absolute paths. The destination folder must be new, outside the backup, with an existing parent.

```bat
node scripts/restore-backup.mjs "D:\Backups\Scabera-marketing-backup-EXAMPLE" "D:\Restored marketing"
npm start -- --user-data-dir="D:\Restored marketing"
```

Check the restored records. Launching without the argument opens the original profile. Keep the two sets of files and keys separate.

## Check and package on Windows

From the same source folder after `npm ci`, run the checks. Choose an absolute staging folder outside the repository.

```bat
npm run typecheck
npm test
npm run stage:personal -- --out "D:\Scabera-builds"
```

Copy the full `private-stage` directory path printed by the packager. Replace the example path below with that directory.

```bat
npm run verify:personal -- "D:\Scabera-builds\Scabera-Marketing-0.6.2-EXAMPLE\private-stage"
```

The default staging command produces an unsigned private ZIP. The verifier checks the staged files, archive, credits and license. Adding `--production` checks distribution prerequisites, including an approved Windows signature and independently approved license and checksum file digests. A successful private check alone does not clear a package for distribution.

### Use a private test ZIP

Extract the entire ZIP into its own folder. Keep `Scabera Marketing.exe` beside its resources. Check the version and license in the app. If Windows reports a security warning, stop and check the package with its supplier.

Before upgrading, save your work, back up your history and quit. Extract the update into a fresh folder and keep the previous one until your history opens. Avoid opening a migrated profile with an older app. For recovery, use the matching old app with a restored copy of its backup.

To remove a portable copy, close it and remove its program folder and shortcuts. This leaves your profile, backups, models and exports on disk. Keep the profile key with any history you intend to use again.
