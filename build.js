// Builds the Polestar community addon "Tailoring Missing Recipes" from
// data/recipes.tsv and What's Training's recipe sources. Run: node build.js
const fs = require("node:fs");
const path = require("node:path");

const PACK = "brink-tailoring";
const FOLDER = "PolestarPack_TailoringMissingRecipes";
const VERSION = "1.0.1";
const WT = "C:/wow/World of Warcraft/_forever_/Interface/AddOns/WhatsTraining_RecipeSources/Camelot";
const GUIDES = [
	{ key: "trainer", id: "trainer", title: "Tailoring missing: Trainer" },
	{ key: "vendor", id: "vendor", title: "Tailoring missing: Vendor & Quest" },
	{ key: "drop", id: "drops", title: "Tailoring missing: Drops" },
];

// Where Polestar 0.5.1's guides place these NPCs differently (by NPC and map).
const POSITIONS = {
	"1347:1453": [53.4, 81.62],
	"1318:1453": [52.91, 74.35],
	"11536:1423": [71.7, 50.23],
	"254151:2521": [63.65, 36.2],
};

// Home zones of the Horde: no place to send an Alliance tailor.
const HORDE_AREAS = new Set([14, 85, 215, 1497, 1637, 1638]);

// Factions Polestar 0.5.1 has a reputation guide for (forever/reputation/*).
const REP_GUIDES = new Set(["Argent Dawn", "Cenarion Circle", "Kirin Tor", "Nightclaw Druids", "Thorium Brotherhood", "Timbermaw Hold", "Zandalar Tribe"]);

// A Lua table literal, as far as the source files use them.
function parseLua(text) {
	let i = 0;
	const value = () => {
		if (text[i] === "{") {
			i++;
			const list = [], map = {};
			let keyed = false;
			while (text[i] !== "}") {
				const key = /^(\w+)=/.exec(text.slice(i, i + 40));
				if (key) { i += key[0].length; map[key[1]] = value(); keyed = true; }
				else list.push(value());
				if (text[i] === ",") i++;
			}
			i++;
			return keyed ? map : list;
		}
		if (text[i] === '"') {
			const m = /"(?:[^"\\]|\\.)*"/y;
			m.lastIndex = i;
			const s = m.exec(text)[0];
			i += s.length;
			return s.slice(1, -1).replace(/\\(.)/g, "$1");
		}
		const m = /-?[\d.]+|true|false/y;
		m.lastIndex = i;
		const found = m.exec(text);
		if (!found) throw new Error("Cannot read: " + text.slice(i, i + 60));
		i = m.lastIndex;
		return JSON.parse(found[0]);
	};
	return value();
}

function parseSources(tailoringLua, dataLua) {
	const rows = (lua, name) => new Map(lua.split(/\r?\n/).flatMap(line => {
		const m = new RegExp("^" + name + "\\[(\\d+)\\]=(\\{.*\\})\\s*$").exec(line);
		return m ? [[Number(m[1]), parseLua(m[2])]] : [];
	}));
	return { recipes: rows(tailoringLua, "r"), sources: rows(dataLua, "s") };
}

const usable = s => s && s.side !== "Horde";
const unique = a => [...new Set(a)];

function candidate(s) {
	const place = (s.places || []).find(p => p.map && p.pins && p.pins.length >= 2);
	if (s.kind !== "npc" || !place) return null;
	const [x, y] = POSITIONS[`${s.id}:${place.map}`] || place.pins;
	return { npc: s.id, npcName: s.name, map: place.map, x, y, ...(s.side === "Alliance" && { faction: "A" }) };
}

const whereIn = areas => s => {
	const area = areas.get((s.places || [])[0]?.area);
	return area ? `${s.name} in ${area}` : s.name;
};

function classify(recipe, sources, pattern, areas = new Map()) {
	const where = whereIn(areas);
	const get = ids => (ids || []).map(n => sources.get(n)).filter(usable);
	const result = (guide, list, note, sold = false) => ({ guide, candidates: list.map(candidate).filter(Boolean), note, sold });

	const trainers = get(recipe.trainers);
	if (trainers.length) return result("trainer", trainers, "Learn from a tailoring trainer.");

	const drops = [];
	for (const drop of recipe.drops || []) {
		const names = unique(get(drop.sources).map(where)).slice(0, 4).join(", ");
		if (drop.category === "world") {
			drops.push(`World drop${drop.levels ? ` from level ${drop.levels.join("-")} mobs` : ""}: check the Auction House.`);
		} else if (drop.category === "zone") {
			if (areas.has(drop.area) && !HORDE_AREAS.has(drop.area)) drops.push(`${drop.method === "fishing" ? "Fishing" : "Drops"} in ${areas.get(drop.area)}.`);
		} else if (names) {
			const how = drop.method === "pickpocket" ? "Pickpocket" : drop.category === "boss" ? "Boss drop" : drop.category === "container" || drop.category === "object" ? "Found in" : "Drops from";
			drops.push(`${how}: ${names}.`);
		}
	}
	// "Fishing in A." "Fishing in B." reads as "Fishing in A, B."
	const fishing = drops.filter(d => d.startsWith("Fishing in "));
	const dropNotes = unique(drops.filter(d => !fishing.includes(d)));
	if (fishing.length) dropNotes.push(`Fishing in ${unique(fishing.map(d => d.slice(11, -1))).join(", ")}.`);

	const notes = [], npcs = [];
	// A seller in a Horde home zone is named only when nobody else sells it.
	const all = get(recipe.vendors);
	const outside = all.filter(x => !HORDE_AREAS.has((x.places || [])[0]?.area));
	const vendors = outside.length ? outside : all;
	if (vendors.length) {
		npcs.push(...vendors);
		const gated = (recipe.vendorOffers || []).some(o => o.requiredQuest);
		const quest = gated ? " (needs a quest first)" : recipe.maybeGated ? " (may need a quest first)" : "";
		notes.push(`Buy ${pattern ? "Pattern: " + pattern : "the recipe"} from ${unique(vendors.map(where)).join(" or ")}${quest}.`);
	}
	for (const quest of recipe.quests || []) {
		const alternatives = quest.alternatives || [];
		const open = alternatives.filter(a => !(a.sides?.length && a.sides.every(side => side === "Horde"))
			&& (!a.starts?.length || get(a.starts).length));
		if (alternatives.length && !open.length) continue;
		const givers = get(open.flatMap(a => a.starts || []));
		const items = get(open.flatMap(a => a.startItems || []));
		npcs.push(...givers);
		const from = givers.length ? " from " + unique(givers.map(where)).join(" or ")
			: items.length ? ", started by the item " + unique(items.map(i => i.name)).join(" or ") : "";
		notes.push(`Quest: ${quest.name}${from}.`);
	}
	if (notes.length) {
		if (dropNotes.length) notes.push("Also: " + dropNotes.join(" "));
		return result("vendor", npcs, notes.join(" "), vendors.length > 0);
	}
	return result(dropNotes.length ? "drop" : null, [], dropNotes.join(" "));
}

const lua = v => {
	if (Array.isArray(v)) return `{ ${v.map(lua).join(", ")} }`;
	if (v && typeof v === "object") return `{ ${Object.entries(v).map(([k, x]) => `${k} = ${lua(x)}`).join(", ")} }`;
	return JSON.stringify(v);
};

const isRecipe = r => r.skill <= 300 && r.name !== "Tailoring";

function renderGuide(guide, entries) {
	const lists = new Map();
	const steps = entries.map(e => {
		let candidates = "";
		if (e.candidates.length) {
			const key = lua(e.candidates);
			if (!lists.has(key)) lists.set(key, lists.size + 1);
			candidates = `, candidates = lists[${lists.get(key)}]`;
		}
		const learn = `t = "learn", spell = ${e.id}, spellName = ${lua(e.name)}, skillLine = 197`;
		// A sold pattern is bought at its vendor first, then learned.
		const goals = e.sold && e.item
			? [`{ t = "buy", item = ${e.item}, itemName = ${lua("Pattern: " + e.name)}${candidates} }`, `{ ${learn} }`]
			: [`{ ${learn}${candidates} }`];
		return `\t\t\t{ title = ${lua(`${e.name} (${e.skill})`)}, note = ${lua(e.note)}, when = ${lua([{ k: "knows", neg: true, spell: e.id }])},\n` +
			`\t\t\t\tgoals = { ${goals.join(", ")} } },`;
	});
	return `do
	local lists = {}
${[...lists].map(([body, n]) => `\tlists[${n}] = ${body}`).join("\n")}
	Polestar.RegisterGuide({
		id = "${PACK}/${guide.id}",
		pack = "${PACK}",
		title = "${guide.title}",
		faction = "Alliance",
		category = "Professions",
		kind = "collectible",
		keywords = { "tailoring", "recipe", "pattern" },
		steps = {
${steps.join("\n")}
		},
	})
end
`;
}

function sort(list, { recipes, sources }, areas, { reputation = new Map(), vendors = new Map(), manual = new Map() } = {}) {
	const unknown = [], byGuide = new Map(GUIDES.map(g => [g.key, []]));
	const listed = new Set(list.map(r => r.id));
	for (const r of list.filter(isRecipe).sort((a, b) => a.skill - b.skill || a.name.localeCompare(b.name))) {
		let source = recipes.get(r.id);
		let found = source && classify(source, sources, r.item ? r.name : null, areas);
		// A vendor only Wowhead names, for a recipe What's Training has no source for.
		const seller = !found?.guide && vendors.has(r.id) && [...sources].find(([, x]) => x.kind === "npc" && x.id === vendors.get(r.id));
		if (seller) found = classify({ vendors: [seller[0]], maybeGated: true }, sources, r.item ? r.name : null, areas);
		// A source looked up by hand, for a recipe neither file places. No NPC, so no arrow.
		if (!found?.guide && manual.has(r.id)) {
			const [guide, note] = manual.get(r.id);
			found = { guide, note, candidates: [], sold: false };
		}
		const needs = reputation.get(r.id);
		if (found?.guide && needs) {
			const faction = needs.split(" - ")[0];
			found.note += ` Requires ${needs}.` + (REP_GUIDES.has(faction) ? ` Farm it with Polestar's ${faction} reputation guide.` : "");
		}
		if (found?.guide) byGuide.get(found.guide).push({ ...r, ...found });
		else unknown.push(`- ${r.id} ${r.name} (skill ${r.skill}): ${source ? "no source an Alliance character can use" : "no known source"}${needs ? ` (requires ${needs})` : ""}`);
	}
	for (const id of recipes.keys()) if (!listed.has(id)) unknown.push(`- ${id}: has a source, but is not in the recipe list`);

	return { byGuide, unknown };
}

function render(list, { recipes, sources }, areas, { reputation, vendors, manual } = {}) {
	const { byGuide, unknown } = sort(list, { recipes, sources }, areas, { reputation, vendors, manual });

	const toc = `## Interface: 16001
## Title: Polestar Community: Tailoring Missing Recipes
## Notes: Community addon for Polestar by Brink
## Author: Brink
## Version: ${VERSION}
## Category: Polestar
## Group: Polestar
## Dependencies: Polestar
## X-Polestar-Pack: ${PACK}
## X-Polestar-Format: 5
## X-Polestar-Needs: 0.3.0
## X-License: MIT
# Generated by build.js. Do not edit.

Pack.lua
Guides.lua
`;
	const pack = `local ADDON = ...
Polestar.RegisterPack({ addon = ADDON, id = "${PACK}", format = 5, title = "Tailoring Missing Recipes", author = "Brink", version = "${VERSION}", license = "MIT", source = "What's Training recipe sources (MIT) and Wowhead Forever" })
`;
	const guides = GUIDES.filter(g => byGuide.get(g.key).length).map(g => renderGuide(g, byGuide.get(g.key))).join("\n");
	return {
		files: { [`${FOLDER}.toc`]: toc, "Pack.lua": pack, "Guides.lua": "-- Generated by build.js. Do not edit.\n" + guides },
		unknown,
		counts: Object.fromEntries(GUIDES.map(g => [g.key, byGuide.get(g.key).length])),
	};
}

// The same guides as Polestar's source format, which polestar.guide builds.
// Its compiler fills in trainers and coordinates from its own data.
const CITIES = [1453, 1455, 1457];

function source(list, data, areas, extra) {
	const { byGuide } = sort(list, data, areas, extra);
	const files = {
		"pack.json": JSON.stringify({
			id: PACK, title: "Tailoring Missing Recipes (Alliance)", author: "Brink", version: VERSION, license: "MIT",
			website: "https://github.com/strandbrink/brink-tailoring",
			source: "What's Training recipe sources (MIT) and Wowhead Forever",
		}, null, "\t") + "\n",
	};
	for (const guide of GUIDES.filter(g => byGuide.get(g.key).length)) {
		const steps = byGuide.get(guide.key).map(e => {
			const goals = [`learn ${e.id} ${JSON.stringify(e.name)}`], directives = [];
			if (e.sold && e.item) {
				const seller = e.candidates.find(c => CITIES.includes(c.map)) || e.candidates[0];
				// The arrow leads to the seller, so the step is in the seller's zone.
				if (seller) directives.push(`zone map ${seller.map}`);
				goals.unshift(`buy ${e.item} ${JSON.stringify("Pattern: " + e.name)}${seller ? " npc " + seller.npc : ""}`);
			}
			return [`step ${e.name} (${e.skill})`, `  tip ${e.note}`, `  when !knows ${e.id}`, ...[...directives, ...goals].map(g => "  " + g)].join("\n");
		});
		files[`guides/${guide.id}.guide`] = [
			`guide ${PACK}/${guide.id}`, `title ${guide.title}`, "faction Alliance", "category Professions", "kind collectible",
			"keywords tailoring, recipe, pattern", "levels 1-60", "zone Stormwind City", "",
		].join("\n") + "\n" + steps.join("\n\n") + "\n";
	}
	return files;
}

module.exports = { parseLua, parseSources, classify, render, source };

if (require.main === module) {
	const read = f => fs.readFileSync(f, "utf8");
	const list = read(path.join(__dirname, "data/recipes.tsv")).trim().split(/\r?\n/).map(line => {
		const [id, skill, name, item] = line.split("\t");
		return { id: Number(id), skill: Number(skill), name, item: Number(item) || null };
	});
	const areas = new Map(read(path.join(__dirname, "data/areas.tsv")).trim().split(/\r?\n/).map(line => {
		const [id, name] = line.split("\t");
		return [Number(id), name];
	}));
	const pairs = file => new Map(read(path.join(__dirname, "data", file)).trim().split(/\r?\n/).map(line => {
		const [id, value] = line.split("\t");
		return [Number(id), value];
	}));
	const extra = {
		reputation: pairs("reputation.tsv"),
		manual: new Map(read(path.join(__dirname, "data", "manual.tsv")).split(/\r?\n/).filter(Boolean).map(l => l.split("\t")).map(([spell, guide, note]) => [Number(spell), [guide, note]])),
		vendors: new Map([...pairs("vendors.tsv")].map(([spell, npc]) => [spell, Number(npc)])),
	};
	const data = parseSources(read(`${WT}/Tailoring.lua`), read(`${WT}/Data.lua`));
	const out = render(list, data, areas, extra);
	const license = read(path.join(__dirname, "LICENSE")) + "\n" + read(path.join(__dirname, "THIRD_PARTY.md"));
	const packFiles = { ...source(list, data, areas, extra), LICENSE: license, "README.md": read(path.join(__dirname, "README.md")) };
	for (const [name, body] of Object.entries(packFiles)) {
		fs.mkdirSync(path.dirname(path.join(__dirname, "pack", name)), { recursive: true });
		fs.writeFileSync(path.join(__dirname, "pack", name), body);
	}
	const dist = path.join(__dirname, "dist", FOLDER);
	fs.mkdirSync(dist, { recursive: true });
	for (const [name, body] of Object.entries(out.files)) fs.writeFileSync(path.join(dist, name), body);
	// The license texts travel with the addon.
	fs.writeFileSync(path.join(dist, "LICENSE.txt"), read(path.join(__dirname, "LICENSE")) + "\n" + read(path.join(__dirname, "THIRD_PARTY.md")));
	fs.writeFileSync(path.join(__dirname, "dist/unknown.md"), `# Tailoring recipes left out\n\n${out.unknown.join("\n")}\n`);
	console.log(out.counts, "unknown:", out.unknown.length);
}
