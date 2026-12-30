# Scabera Marketing

Choose from **72 built-in marketing skills** or just start a chat. Turn the reply into a post, story or banner you can edit and export. Use models on your computer, connect supported AI subscriptions or choose a different model for each step. No subscription is required for local models.

[Take the tour](https://marketing.scabera.com/) · [Run on Windows](#run-on-windows) · [Browse the skills](skills/catalog.json)

[![Four starter workflows in Scabera Marketing for campaign launches, brand strategy, prospect pitches and weekly content](docs/images/workflows.png)](https://marketing.scabera.com/#tour)

## Why Scabera Marketing?

I started Scabera because I wanted all my AI models in one window. I built [Scabera Code](https://github.com/KOTF-py/scabera-code) around that idea.

I wanted people to be able to try the marketing skills shared on GitHub without having to install each one. I also wanted to see what happened between two replies. If one model wrote a paragraph and another edited it, what did the editor actually receive? Which instructions did it follow?

That became Scabera Marketing. You can open each step, read the input and decide which version to keep.

One of the last things I asked for was the simplest. I wanted to be able to open the app and just talk to it.

![A local chat in Scabera Marketing beside an editable social post for a print swap](docs/images/marketing.png)

*I ran Qwen 3.5 4B locally, then edited the copy in the design panel.*

[Free for personal, noncommercial use](#personal-use) · [License](LICENSE)

[Scabera](https://scabera.com/apps/marketing) · [The story](https://maouhoub.com/insights/why-i-built-scabera-marketing/) · [More projects](https://maouhoub.com/work/#scabera-marketing)

## Run on Windows

On **Windows x64**, install **Node.js 24** with npm. Clone this repository or extract the source ZIP. Open **Command Prompt** beside `package.json`.

```bat
npm ci
npm run build
npm start
```

`npm start` opens the desktop window, even without a model. Next time, run that command alone.

For local replies, run **Ollama** or **LM Studio**. With **Unsloth Studio’s llama.cpp runtime** installed, you can load a GGUF from the picker with Studio closed. Open **Model setup** in the model picker for installation and connection steps.

## Connect your subscriptions

AI replies can be incomplete, wrong or out of date. Check factual claims against independent sources before relying on them.

**Using Claude** requires a separate installation of Claude Code. Sign in there with your own account. Check `/status` in Claude Code and confirm the billing method in Scabera. A configured API key or gateway can take priority over a subscription. Check your [authentication settings](https://code.claude.com/docs/en/authentication#authentication-precedence) before sending. Your provider's terms and billing apply.

Start in **Models & usage** and choose **Show cloud providers**. Sign in through the provider’s own software on your computer. Scabera supports ChatGPT through Codex, Claude through Claude Code, Gemini through Antigravity and Mistral through Vibe. Availability depends on your plan and the installed client.

Choose **Check** or **Check sign-in** beside the provider, then select a model. You can also pick a model for each step under **Review agents**. Scabera shows any usage limits the client reports.

Every session starts in **Local only** mode. Check the destination before you send. Chat and single-step projects go straight to the selected model. Multi-step projects with a cloud model show a review first. A cloud step can receive your brand profile, attachments and earlier local drafts. Provider charges may apply. [Connection and privacy details](docs/EDITION.md#cloud-providers)

## Chat or use a skill

In **Studio**, choose a local model, type a question and press **Enter**. For example, try this.

> I wanted all my AI models in one app. Somehow I ended up building two. Before I write about it, ask me one question a reader might have.

To try a skill, start a new project in **Studio**. Choose **Add skill**, open **Copy editor** and select **Add to workflow**. Choose **Review agents**, then **Done**. Paste a paragraph, describe the edit you want and choose **Run**.

Under **Agent activity**, select the step. **Input** shows what your model received. **Output** shows the result. You can edit the text and save a version before you approve it. Approval stays on your computer.

## Try a B2B pipeline review

Open **Studio → B2B pipeline**. Start with the fictional deals. Northline has someone to champion the pilot and someone to review the migration. Who will approve the budget? **Buyer checklist** gives you editable questions without copying the deal value, names or private notes. For an internal plan, choose **Prepare buyer brief**, check the evidence and open it in Studio. Edit the brief and choose your models before you run it.

* **Buying group** shows confirmed roles per deal. Change the required roles under **Rules**. A hold pauses briefs for the entire account.
* **Stalled deals** measures time since a meeting, reply or demo. A page view never resets the clock. Pick a deal to build an internal recovery plan.
* **Campaigns** separates the recorded source from other campaign touches. Each deal counts once per campaign in its own currency. Assists can overlap across campaigns. The review helps design a test for incremental impact.

**Import data** accepts a local CSV, TSV or pasted table. Use **Copy example CSV** for the format. Enter one row per touch and use the same deal ID for all touches on one opportunity. Match the account name across products. Use fictional or anonymized data for personal practice.

The snapshot stays in memory per brand until cleared or the window closes. A prepared brief can include notes from the eight latest touches. Campaign briefs use totals. Review the text before copying or running it. A run can save the brief in history and send it to the model you select. No CRM sync or automatic outreach.

## Make a visual

Choose **Design** in Studio and add your notes. Or choose **Create design** on a reply. Edit the words next to the conversation, try a different layout or bring in a photo from your computer. **Ask for changes** puts the copy back into chat for you to revise. Choose **Use this copy** on the reply you like.

**Save version** keeps an editable copy with the project. **Export PNG** saves a square post (1080 × 1080), story (1080 × 1920) or banner (1600 × 900). The artwork uses built-in layouts or your own photo. No image service is required.

![The Paper Club invitation exported as a square post, vertical story and wide banner](docs/images/export.png)

## Reuse a workflow

Try **Marketing brief → Landing page copy → Copy editor**. Pick a model for each step or use the same local model for all three.

After you finish three projects with the same sequence of two to six skills in one brand, it appears under **My workflows**. Choose **Use workflow** to load the steps. Your current brief stays in place. Check the models and choose **Run** when you’re ready.

The shortcut comes from your saved projects. It doesn’t copy previous drafts or model choices. It disappears if fewer than three matching projects remain. You can also hide it and restore it from **Skill library**.

<details>
<summary>Test and package a private Windows build</summary>

Run `npm run typecheck` and `npm test`. Stage the unsigned ZIP outside the repository. For verification, use the actual `private-stage` path printed by the first command.

```bat
npm run stage:personal -- --out "D:\Scabera-builds"
npm run verify:personal -- "D:\Scabera-builds\Scabera-Marketing-0.6.2-EXAMPLE\private-stage"
```

</details>

[Windows guide and backups](docs/EDITION.md) · [Experimental Mac builds](docs/MAC.md) · [Source map](docs/SOURCE-SCOPE.md)

## Personal use

Source-available under the [Scabera Personal Use License 1.0](LICENSE). Study, run and privately modify it for individual, noncommercial use. See section 4 for sharing terms. Other uses require [separate written permission](mailto:reda@scabera.com).

[Software credits](THIRD_PARTY_NOTICES.md) · [Workflow sources and licenses](skills/README.md)
