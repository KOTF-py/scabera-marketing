# Inside Scabera Marketing

This repository contains the desktop application, tests, documentation and packaging tools. Start with `README.md` to run the window or `docs/EDITION.md` for private packaging and recovery.

## Follow a draft

1. Start in `ui/marketing.tsx`. Studio handles the brand, brief, skill picker and model selection. `ui/conversation.tsx` handles chat and suggestions.
2. Open `skills/catalog.json` to read all 72 adapted workflows. `skills/README.md` explains the sources, modifications and verification steps. The supplied license texts live in `skills/licenses/`.
3. In `src/studio.mjs`, follow `prepareProject` and `agentBrief` to see which instructions and earlier drafts reach each model. `prepareConversation` builds follow-up context. `src/engine.mjs` schedules the steps and streams replies.
4. In `ui/run.tsx`, inspect the input, output, timeline, versions and approval controls. `ui/claims.ts` covers automated review hints. A warning can flag a number for checking. Only you can decide whether the brief supports it.
5. `ui/creative.tsx` and `ui/artwork.ts` draw the poster on a local canvas. `src/designs.mjs` stores versioned snapshots separately from draft approvals.
6. The local project store in `src/studio.mjs` records edits and approval decisions. Check `test/skills.test.mjs` for catalog attribution and `test/conversation.test.mjs` for chat behavior.

## Desktop and model connections

| Start here | What to look for |
| --- | --- |
| `ui/index.html` and `ui/brand.png` | The application shell and Scabera hat. |
| `src/main.mjs` and `src/preload.cjs` | The Electron window, user profile and operations exposed to the interface. |
| `src/providers/` and `src/runtime.mjs` | Connections to local Ollama and LM Studio servers, Unsloth Studio integration, file discovery and direct GGUF loading. |
| `src/integrations.mjs` and `src/providers/` | Optional Codex, Claude Code, Antigravity and Vibe clients. Each user signs in separately. |
| `src/engine.mjs` and `ui/usage.tsx` | Local mode, cloud consent, model discovery and reported plan usage. |
| `src/host-client.mjs` and `src/local-host.mjs` | Requests to the local model process, loading and switching. |
| `src/backup.mjs` and `scripts/restore-backup.mjs` | Backup contents, checksums and restoring to a new profile. |
| `package.json` and `package-lock.json` | Commands, direct dependencies and locked versions. |
| `scripts/` and `test/` | Build and verification tools plus automated checks. |

## What you supply

Install dependencies and Electron using npm. Choose a compatible local runtime and model or install a provider’s client separately. This package includes no model weights, training code, provider accounts, saved user records, credentials, signing keys or application downloads. Organization administration, server-side permissions, independent review and audit services stay outside this edition.

The Scabera Personal Use License 1.0 permits individuals to build and privately modify the covered materials for personal, noncommercial use. Read `LICENSE` in the source or `LICENSE-Scabera` beside the packaged documents. Section 4 covers sharing. Professional, client, organizational or revenue-generating use requires separate written permission from reda@scabera.com. See `THIRD_PARTY_NOTICES.md` for separately licensed materials.

Keep private test builds on devices you control. Windows distribution checks require approved signatures and digests. The Mac build still needs native testing, Developer ID signing, notarization and Gatekeeper checks.
