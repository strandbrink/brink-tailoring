# Tailoring Missing Recipes

A community addon for [Polestar](https://polestar.guide) on World of Warcraft:
Forever, **Alliance only**. It lists the tailoring recipes your character has not
learned yet, and where to get each one.

| Guide | What it shows |
|---|---|
| Tailoring missing: Trainer | the arrow leads to a tailoring trainer |
| Tailoring missing: Vendor & Quest | buy the pattern, then learn it; reputation needs are noted |
| Tailoring missing: Drops | where the pattern drops |

## Install

1. Install Polestar.
2. Copy `dist/PolestarPack_TailoringMissingRecipes` into
   `World of Warcraft/_forever_/Interface/AddOns/`.
3. Restart the game.

## Known limits

- Recipes without a known source are left out: see [dist/unknown.md](dist/unknown.md).
- Not every NPC position could be confirmed by a second source.
- The source guides in `pack/` pass Polestar's lint and playtest on GitHub.
  That lint run cannot check the recipe names and spell ids, because it lacks
  Polestar's profession data.
- The ready-made addon in `dist/` is written directly in Polestar's addon format
  and is not covered by those checks.

Found a mistake? Please [open an issue](https://github.com/strandbrink/brink-tailoring/issues).

## Building

Needs Node 24 and, for the recipe sources, the installed What's Training addon
(the path is set in `build.js`).

```sh
node --test
node build.js
```

See [THIRD_PARTY.md](THIRD_PARTY.md) for data sources and credits.
