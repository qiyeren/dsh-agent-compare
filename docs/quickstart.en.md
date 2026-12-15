# Quick start

[中文](quickstart.md) · **English**

## Your first comparison

1. **Enable the plugin.** Follow the [installation guide](../README.en.md#install) for `dsh-agent-compare`. In DSH Desktop, enable AgentCompare under **Plugins → Installed**, quit completely and reopen. For Web, restart the relevant DSH service and reload the page.
2. **Select A|B and type in the usual composer.** On first use, keep the recommended settings. Your current model makes two versions, Conservative and Bold, in a blind comparison with 30 minutes per version. If you have saved settings, check the summary above the composer.
3. **Try the results.** Ask “Explain how rainbows form to a child in three sentences.” Read both answers. To try live pages, choose **More settings → Try built-in example**. This uses a real model in a separate shop repository. Changes stay in the example project.
4. **Decide what to keep.** A [blind comparison](blind-comparison.md#english) reveals the models and styles after your pick. Select reasons or leave a note to guide the next turn. To write files to the project, inspect the differences, shared checks and target path, then confirm adoption. The plugin checks later edits and rehearses the change when needed. You can undo a successful adoption on the card.

## Compare more versions

- Choose **2–6 versions** above the composer. Compare different [styles](../README.en.md#styles) on one model, or pick a distinct configured model for each version and use one style.
- Open comparisons keep the selected order. Blind comparisons shuffle the versions and label them A–F. With focus in the comparison card, press `1` through `6` to focus an available version, or `0` for all. While at least three remain, set one aside and restore it later.
- Each additional version uses a separate copy and consumes model usage. Git projects include the current files. Outside Git, each version starts empty in a private workspace. See [folders and project types](workspaces-and-projects.md#english).

## Check usage before sending

Expand the estimate to see approximate **task text** tokens for one version and for all versions together. The estimate counts roughly four ASCII characters or one other character per token. Context, instructions, tools and output add to usage. The final total and cost are unknown.

Under **More settings**, adjust the time limit and **Token threshold per version**. The threshold is off by default. When enabled, it applies separately to each version, including cached tokens. A reported 80% triggers a warning. At the threshold the plugin requests a stop for that version, then checks files already written. A single report can exceed the threshold or arrive after completion. If totals are incomplete, stop manually. The threshold cannot guarantee a spending cap.

For stopped previews or interrupted adoption, see [records and recovery](runs-and-recovery.en.md). To reclaim dependency copies, inspect [copy space](copy-cleanup.md#english). See the full guide’s version and compatibility sections for released features and known limitations.
