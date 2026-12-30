# Scabera Marketing for Mac

This is an experimental build guide. The repository contains source only. The Scabera Personal Use License 1.0 covers the original materials for personal, noncommercial use.

A Windows machine can assemble the ZIP and check its contents. To verify launch, local inference, Keychain access and recovery, use a real Mac. The private package has no Developer ID signature, notarization or native test result. Keep it private. If macOS blocks launch, record the warning and stop. Leave Gatekeeper and quarantine protections in place.

## Build privately on Windows or Mac

Use Node.js 24, npm and Python 3.11 or later. Set `PYTHON` to the full interpreter path if needed. Run the following in the folder containing `package.json`.

```sh
npm ci
npm run typecheck
npm run build
npm test
```

Choose the target processor and obtain the corresponding pinned Electron 45.8.2 runtime. Keep its original filename in a dedicated folder.

| Target | Runtime | Option |
| --- | --- | --- |
| Apple silicon | [electron-v45.8.2-darwin-arm64.zip](https://github.com/electron/electron/releases/download/v45.8.2/electron-v45.8.2-darwin-arm64.zip) | `--arch arm64` |
| Intel | [electron-v45.8.2-darwin-x64.zip](https://github.com/electron/electron/releases/download/v45.8.2/electron-v45.8.2-darwin-x64.zip) | `--arch x64` |
| Both | Both ZIPs in the same folder | `--arch both` or omit the option |

Use absolute paths and an output folder outside this repository. This example builds for Apple silicon. On Windows, use absolute Windows paths and replace `python3` with `python`.

```sh
npm run stage:mac -- --runtime-dir "/path/to/runtimes" --out "/path/to/private-builds" --arch arm64
```

The packager compares the runtime SHA-256 digest with the installed Electron package, assembles Scabera Marketing and verifies the archive. Keep the ZIP intact so executable permissions and framework links survive the transfer.

To repeat verification, use the actual `private-stage` directory printed by the command. Change `arm64` to `x64` for Intel.

```sh
python3 -B scripts/verify-mac.py "/path/to/private-stage/Scabera-Marketing-0.6.2-mac-arm64-private.zip" --runtime-dir "/path/to/runtimes"
python3 -B -m unittest discover -s test -p 'test_verify_mac.py'
```

The verifier checks architecture, helpers, framework contents, links, app assets, credits and license. Its `--production` option rejects a private archive.

## Test on a Mac

1. Use a disposable Mac account and synthetic examples. The app can create a login Keychain item. Keep the matching ZIP beside `mac-smoke.sh` and `SHA256SUMS.txt`. Compare its digest with an independently trusted build record.
2. Open Terminal in the staging folder and run `/bin/bash mac-smoke.sh`. It selects the native architecture, checks the ZIP, extracts it with `ditto` and opens a fresh profile in a new private folder inside your home directory.
3. Save a small test example. Quit with Command+Q. The script reopens the app. Check the contents manually and quit again. The script checks that a protected database exists and the wrapped key stayed the same.

### Checks to record

- Record Mac model, chip, OS version, ZIP digest and any startup or Keychain messages. Test each processor separately.
- Start in Studio, edit a fictional brand and use Command+K to open the skill library. Pick two skills, assign a local model and press Command+Return. Check the step order, handoff and final draft. Discuss the draft and cancel a suggestion, then save an edit. Confirm approval and version history. Export a file and read its text.
- Check Command+Shift+M for models, Command+M for minimize, paste, resize, full screen and quit.
- Verify that the model picker starts with local providers only. Open **Models & usage** and choose **Show cloud providers**. Check which installed clients appear without sending a prompt. Choose **Use local only**. Quit and reopen the app. Confirm that cloud choices stay hidden until you enable them again.
- Test **History & backups** and restore into a new profile. In an isolated test account, check that denying Keychain access stops startup without replacing the key or creating unprotected history.

## Local models

Use Ollama or LM Studio as a local server. Check its logging and forwarding settings before sending private text. For direct GGUF switching, install a compatible llama.cpp separately. The app checks Homebrew and Unsloth locations for an executable `llama-server`.

Place test GGUF files in `~/Models` or `~/Library/Application Support/Scabera Personal/models`. The picker also checks known Hugging Face, Unsloth, LM Studio and llama.cpp folders. Try loading, switching, stopping and unloading a model.

The app requests Metal on Apple silicon and can retry on CPU. Confirm GPU use with runtime diagnostics or Activity Monitor during inference. The Intel build requests CPU inference. Model weights and inference engines are separate installs.

## Restore a test backup

Use the original computer, Mac account, app and Keychain entry. Windows and Mac backups use different formats. Keep the original profile intact. Quit the app, then run these commands from the prepared source, replacing the example paths. Use an existing backup and an unused absolute destination outside the backup.

```sh
node scripts/restore-backup.mjs "$HOME/Backups/Scabera-marketing-backup-EXAMPLE" "$HOME/Restored marketing"
open -n "/path/to/Scabera Marketing.app" --args "--user-data-dir=$HOME/Restored marketing"
```

Check the restored content manually. Before release, test a stable signing identity across upgrades, Developer ID signing, notarization, a stapled ticket and Gatekeeper on a clean Mac. The packaging tools here do not submit or publish anything. See [Electron signing guidance](https://www.electronjs.org/docs/latest/tutorial/code-signing).
