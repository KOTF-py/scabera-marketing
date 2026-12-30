# Scabera Marketing skill library

This library contains 72 adapted workflows in eight categories. You can read the instructions offline. Run the steps locally or choose a supported cloud provider. A cloud step can receive earlier local drafts. Check the destination for each step before running a project. Each step receives its instructions, your brief, the brand profile and relevant text from earlier steps. Check your local model server’s logging and forwarding settings before using private material.

Each entry in `catalog.json` contains a stable ID, display title, description, category, plain text instructions, author, license, GitHub source link at a fixed commit and SHA-256 digest of the original upstream file. The digest identifies the upstream file. Scabera's adapted text differs from that file.

## Design a creative asset

For a launch, try **Social carousel** for the swipe sequence and **Social cover card** for the opening frame. Use **Campaign theme** to carry the treatment over to **Email layout** and **Landing page layout**. Supply your actual offer and any copy or claims you have approved.

The design prompts return copy, layout and accessibility notes. They do not download external media, generate image files, use a paid image API or publish to a channel. Choose **Create design** on a result to edit its visible copy and export a PNG in the app. Keep production notes out of the final visible copy.

## Sources and changes

| Source | Adaptations | Scope | License supplied with this build |
| --- | ---: | --- | --- |
| [Corey Haines](https://github.com/coreyhaines31/marketingskills/tree/47035bbd89c1b472dc54c011189d234d68e9c234/skills) | 50 | Strategy, research, creative, acquisition, conversion, retention, analytics and sales | [MIT, copyright 2025 Corey Haines](licenses/coreyhaines31-MIT.txt) |
| [Anthropic marketing plugin](https://github.com/anthropics/knowledge-work-plugins/tree/cda82fc853026cda5cfac488ea6d931cf5c89859/marketing) | 5 | Brand review, campaign planning, competitive briefs, email sequences and performance reports | [Apache License 2.0, marketing subdirectory](licenses/anthropics-Apache-2.0.txt) |
| [Infinite Labs OS](https://github.com/Infinite-Labs-AI/infinite-skills/tree/18c7a16553cee8af7ce24be50b92c101e7f7f8be/skills) | 5 | Marketing and creative briefs, positioning, distribution and product page review | [MIT, copyright 2026 Infinite Labs OS](licenses/Infinite-Labs-AI-MIT.txt) |
| [Jim Liu, Baoyu Skills](https://github.com/JimLiu/baoyu-skills/tree/bf1ff076e25f8da4a339eb1c8cf03361fea5ea4c/skills) | 7 | Social cards, decks, infographics, diagrams and illustrations | [MIT, copyright 2026 Jim Liu](licenses/JimLiu-MIT.txt) |
| [Anthropic design skills](https://github.com/anthropics/skills/tree/719bc4d770751e89b8937629f83a2f87bcdef070/skills) | 3 | Campaign posters, themes and landing page layouts | [Apache License 2.0, individual skill licenses](licenses/anthropics-Apache-2.0.txt) |
| [Resend Skills](https://github.com/resend/resend-skills/tree/cf55671722e130d74afe5166d222095007eb02c8/skills) | 2 | Email layout and preflight | [MIT, copyright 2026 Resend](licenses/resend-MIT.txt) |

**Modification notice.** Scabera rewrote each selected workflow as a short three-step brief with a deliverable and evidence checks. This includes five Anthropic marketing workflows and three Apache-licensed design guides. The design adaptations exclude fonts, example images, templates and generation tools. Every changed entry carries `adapted: true`. The table identifies the original authors and projects. Keep these notices, the source links and the supplied licenses with distributed copies.

## How we chose the workflows

We favored tasks a marketer can complete or scope from supplied evidence. Each workflow needs a distinct purpose and a useful deliverable. When sources covered similar jobs, we kept the most relevant approach or separated the work into different user decisions, such as diagnosing an existing email series versus drafting a new one.

We omitted broad duplicates and jobs that rely on external automation, such as submitting listings or dispatching a council of agents. We removed setup steps, scripts, live connectors, private file conventions, vendor promotions, automatic publication and assumptions about account access. No upstream scripts or plugin code are bundled. These workflows produce reviewable drafts, audits and plans. A URL alone does not provide evidence of a page’s contents.

The instructions ask for text-only work. Tool restrictions and approval boundaries also need enforcement by the host and model provider. A skill cannot enforce them. Reports and calculations still need factual review.

## Verification and maintenance

Run `node --test test/skills.test.mjs` from the project root for offline coverage, structure, attribution and license checks. For an explicit network check, set `SCABERA_VERIFY_SKILL_SOURCES=1` for that command only. It reads the 72 pinned Markdown files and eight upstream license files from the public GitHub raw-content host and compares their digests without executing upstream code. No provider, prompt or client information is needed.

Review new upstream revisions by hand before updating the catalog. Check the exact license and any notice requirements at the new commit. Review each adapted instruction for evidence requirements, hidden characters, unsafe actions, missing dependencies and unsupported promises. Update the source hashes, license files and verification fixtures together. The library has no automatic updater.
