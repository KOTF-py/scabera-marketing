# Third-party notices

Scabera Marketing Personal, version 0.6.2

Third-party software, fonts, icons and skill materials retain their own licenses. The Scabera Personal Use License does not limit permissions those licenses grant. This notice grants no additional rights.

## Where to find the terms

On Mac, open the app bundle’s Contents/Resources folder to find the packaged documents.

| Material | Personal source tree | Packaged documents |
| --- | --- | --- |
| JavaScript, styles, icons and fonts | `package.json` and `package-lock.json` identify dependencies. After installation, each package's license files are in its directory under `node_modules/`. | `Dependency-Licenses.txt` contains the bundled packages' license texts and copyright notices. `SBOM.cdx.json` lists the package versions for that app. |
| Electron | `node_modules/electron/dist/LICENSE` after installation | `LICENSE-electron` |
| Chromium runtime credits, including Node.js, V8, FFmpeg and SwiftShader | `node_modules/electron/dist/LICENSES.chromium.html` after installation | `LICENSES.chromium.html` |
| Marketing skill materials | `skills/` | `resources/app/build/skills/` on Windows or `Contents/Resources/app/build/skills/` on Mac |

## Software and visual assets

This application uses Electron, React, React DOM, Scheduler, react-markdown and remark-gfm under the MIT License. The package notices cover supporting libraries, including `@ungap/structured-clone` under ISC.

Lucide icons come from `lucide-react`. Its license file includes the ISC notice for Lucide Icons and Contributors and the MIT notice for the listed icons derived from Feather by Cole Bemis.

This application includes Poppins from Fontsource under the SIL Open Font License 1.1. Copyright 2020 The Poppins Project Authors (https://github.com/itfoundry/Poppins).

## Adapted Marketing skills

Scabera rewrote 72 workflows as short three-step briefs with deliverables and evidence checks. All eight Anthropic guides were modified. Each skill's entry in `catalog.json` records the author, license, pinned source URL and SHA-256 digest of the upstream file. The skill folder also contains `README.md` and the following license texts.

| Upstream project | Adaptations | License and file relative to the skill folder |
| --- | ---: | --- |
| Corey Haines, marketingskills, copyright 2025 Corey Haines | 50 | MIT, `licenses/coreyhaines31-MIT.txt` |
| Anthropic, knowledge-work-plugins, marketing directory | 5 | Apache License 2.0, `licenses/anthropics-Apache-2.0.txt` |
| Infinite Labs OS, infinite-skills, copyright 2026 Infinite Labs OS | 5 | MIT, `licenses/Infinite-Labs-AI-MIT.txt` |
| Jim Liu, Baoyu Skills, copyright 2026 Jim Liu | 7 | MIT, `licenses/JimLiu-MIT.txt` |
| Anthropic, design skills | 3 | Apache License 2.0, `licenses/anthropics-Apache-2.0.txt` |
| Resend, Resend Skills, copyright 2026 Resend | 2 | MIT, `licenses/resend-MIT.txt` |

## Separately supplied software and models

Model weights and local inference software such as Ollama, LM Studio, Unsloth Studio and llama.cpp are supplied separately. Their respective licenses and service terms apply. This application does not supply a model license or provider account.

The optional account connectors communicate with separately installed Codex, Claude Code, Antigravity and Vibe agents. Scabera includes no copies of those agents or their account credentials. Provider names identify compatible services.
