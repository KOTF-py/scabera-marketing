# Contributing to Scabera Marketing

Use a [bug report or feature request](https://github.com/KOTF-py/scabera-marketing/issues/new/choose) for a public discussion. For a possible vulnerability or unintended disclosure, follow [SECURITY.md](SECURITY.md) privately.

This project is source-available under the [Scabera Personal Use License](LICENSE). Sections 2 through 4 explain personal use, when you need separate permission and how to propose a patch. Only submit work you have the right to share. Preserve third-party credits and identify any new source and its license.

## Check a change on Windows

Use Windows x64, Node.js 24 with npm and Python 3.11 or later. Open Command Prompt in the folder containing `package.json`. Use a fresh checkout. The first command installs the locked dependencies and replaces an existing `node_modules` folder.

```bat
npm ci --ignore-scripts --no-audit --no-fund
npm run typecheck
npm run build
npm test
python -B -m unittest discover -s test -p "test_*.py"
```

The automated checks use fixtures. You can run them without an AI account, model weights or signing credentials. The Python tests check the Mac archive verifier. See the [Mac guide](docs/MAC.md) for native testing.

For a quick check while editing, run a single test file.

```bat
node --test test/revisions.test.mjs
```

## Try the interface

Run `npm start` after building. Electron may download its desktop runtime on first launch. Rebuild after changing source files. Use **Local only** and fictional examples.

In **Studio**, add **Copy editor** and ask a local model to shorten a fictional product description. In **Agent activity**, verify the input and result. Save an edit, reopen the project and check that you can still find the earlier version.

For UI changes, check the keyboard path, visible focus, light and dark themes and a narrow window. Use a disposable profile for backup and restore checks. A short description of the result is enough if a screenshot would expose private details.

## Propose a patch

Keep one behavior change per pull request. Explain the problem, show how to reproduce it and list the checks you ran. Add a regression test for a bug fix when possible. For a new skill, include a pinned source, attribution, permission to adapt it and a test of the expected output instructions.

Review the staged diff for secrets, unrelated edits and generated files. Leave out builds, account data, chat history, backups, logs, model weights and local configuration. Only change the lockfile when a dependency change requires it.
