const test = require("node:test");
const assert = require("node:assert");
const { parseSources, classify, render, source } = require("./build.js");

const DATA = `local s = {}
do local function fill()
s[1]={kind="npc",id=10,name="Ally Trainer",side="Alliance",places={{area=12,map=1429,pins={46.38,62.05,1,2}}}}
s[2]={kind="npc",id=20,name="Horde Vendor",side="Horde",places={{area=17,map=1413,pins={44.84,59.46}}}}
s[3]={kind="npc",id=30,name="Cave Boss",places={{area=2017}}}
s[4]={kind="npc",id=40,name="Ally Vendor",side="Alliance",places={{area=12,map=1429,pins={10,11}}}}
end fill() end
WhatsTraining_RecipeSourcesData = { sources = s, recipes = {} }`;
const SRC = `local r = WhatsTraining_RecipeSourcesData.recipes
do local function fill()
r[2385]={trainers={1}}
r[100]={vendors={2}}
r[101]={trainers={1},vendors={4},drops={{category="world",levels={5,15}}}}
r[102]={drops={{category="boss",instance=329,sources={3}},{category="zone",area=1,method="fishing"}}}
r[103]={vendors={4}}
r[104]={quests={{name="Sacred Cloth",level=50,alternatives={{areas={361},starts={3},ends={3},id=6032}}}}}
r[999]={trainers={1}}
end fill() end`;

const AREAS = new Map([[1, "Dun Morogh"], [12, "Elwynn Forest"]]);
const data = () => parseSources(SRC.replace(/\n/g, "\r\n"), DATA.replace(/\n/g, "\r\n"));
const list = (...ids) => ids.map(([id, skill, name, item]) => ({ id, skill, name, item }));
const of = id => { const d = data(); return classify(d.recipes.get(id), d.sources, null, AREAS); };

test("parses both files with CRLF", () => {
	const d = data();
	assert.equal(d.recipes.size, 7);
	assert.equal(d.sources.get(1).places[0].pins[0], 46.38);
});

test("horde-only source is left out and the recipe is unknown", () => {
	assert.equal(of(100).guide, null);
	const out = render(list([100, 5, "Horde Thing"]), data());
	assert.match(out.unknown.join("\n"), /100.*Horde Thing/);
	assert.doesNotMatch(out.files["Guides.lua"], /spell = 100\b/);
});

test("recipes in only one list are reported", () => {
	const out = render(list([555, 5, "No Source"], [2385, 10, "Brown Linen Vest"]), data());
	assert.match(out.unknown.join("\n"), /555.*No Source/);
	assert.match(out.unknown.join("\n"), /999.*not in the recipe list/);
});

test("several source kinds: once, trainer first", () => {
	assert.equal(of(101).guide, "trainer");
	const out = render(list([101, 5, "Both"]), data());
	assert.equal(out.files["Guides.lua"].match(/t = "learn", spell = 101,/g).length, 1);
});

test("drop steps are not optional, so the guide does not skip past them", () => {
	const out = render(list([102, 280, "Rare Thing"]), data());
	assert.equal(of(102).guide, "drop");
	assert.doesNotMatch(out.files["Guides.lua"], /optional/);
});

test("source without coordinates keeps its note and has no map", () => {
	const c = of(104);
	assert.equal(c.guide, "vendor");
	assert.equal(c.candidates.length, 0);
	assert.match(c.note, /Sacred Cloth.*Cave Boss/);
});

test("drop note names boss and fishing zone", () => {
	assert.match(of(102).note, /Cave Boss/);
	assert.match(of(102).note, /Fishing in Dun Morogh/);
});

test("vendor note names the pattern, candidates carry coordinates", () => {
	const out = render(list([103, 75, "Green Bag", 4292]), data());
	const lua = out.files["Guides.lua"];
	assert.match(lua, /npc = 40, npcName = "Ally Vendor", map = 1429, x = 10, y = 11/);
	assert.match(lua, /Pattern: Green Bag/);
});

test("trainer step has learn goal and knows condition", () => {
	const lua = render(list([2385, 10, "Brown Linen Vest"]), data()).files["Guides.lua"];
	assert.match(lua, /title = "Brown Linen Vest \(10\)"/);
	assert.match(lua, /when = \{ \{ k = "knows", neg = true, spell = 2385 \} \}/);
	assert.match(lua, /t = "learn", spell = 2385, spellName = "Brown Linen Vest", skillLine = 197/);
});

test("steps are ordered by skill, then name; ranks are skipped", () => {
	const d = data();
	for (const id of [1, 2, 3]) d.recipes.set(id, { trainers: [1] });
	const out = render(list([1, 50, "Zed"], [2, 50, "Abe"], [3, 9999, "Tailoring"]), d);
	const lua = out.files["Guides.lua"];
	assert.ok(lua.indexOf('"Abe (50)"') < lua.indexOf('"Zed (50)"'));
	assert.doesNotMatch(lua, /9999/);
});

test("area names are written out; an unknown area is left off, never a token", () => {
	const d = data();
	const lua = render(list([102, 280, "Rare Thing"], [103, 75, "Green Bag", 4292], [104, 90, "Cloth"]), d, AREAS).files["Guides.lua"];
	assert.match(lua, /Ally Vendor in Elwynn Forest/);
	assert.match(lua, /Cave Boss/);
	assert.doesNotMatch(lua, /\{area:|undefined/);
});

test("corrected NPC positions replace What's Training's", () => {
	const d = data();
	d.sources.set(9, { kind: "npc", id: 1347, name: "Alexandra Bolero", side: "Alliance", places: [{ map: 1453, pins: [43.4, 74] }] });
	d.recipes.set(105, { vendors: [9] });
	assert.deepEqual(classify(d.recipes.get(105), d.sources).candidates[0], { npc: 1347, npcName: "Alexandra Bolero", map: 1453, x: 53.4, y: 81.62, faction: "A" });
});

const one = (recipe, row = [200, 100, "Thing", 7000], extra) => {
	const d = data();
	d.recipes.set(200, recipe);
	return render(list(row), d, AREAS, extra).files["Guides.lua"];
};

test("every guide is Alliance only", () => {
	const lua = render(list([2385, 10, "A"], [103, 75, "B"], [102, 280, "C"]), data(), AREAS).files["Guides.lua"];
	assert.equal(lua.match(/RegisterGuide/g).length, 3);
	assert.equal(lua.match(/faction = "Alliance",\n\t\tcategory/g).length, 3);
});

test("reputation requirement is in the note", () => {
	assert.match(one({ vendors: [4] }, undefined, { reputation: new Map([[200, "Timbermaw Hold - Honored"]]) }), /Requires Timbermaw Hold - Honored\./);
});

test("a sold pattern is bought first, then learned", () => {
	const lua = one({ vendors: [4] });
	assert.match(lua, /t = "buy", item = 7000, itemName = "Pattern: Thing", candidates = lists\[1\] \}, \{ t = "learn", spell = 200, spellName = "Thing", skillLine = 197 \}/);
});

test("a quest alternative for Horde is left out", () => {
	const d = data();
	const c = classify({ quests: [{ name: "Q", alternatives: [{ sides: ["Horde"], starts: [] }] }] }, d.sources);
	assert.equal(c.guide, null);
});

test("a quest started by an item names the item", () => {
	const d = data();
	d.sources.set(8, { kind: "item", id: 5, name: "Sealed Letter" });
	const c = classify({ quests: [{ name: "Q", alternatives: [{ startItems: [8] }] }] }, d.sources);
	assert.match(c.note, /Quest: Q, started by the item Sealed Letter\./);
});

test("Horde home zones are not suggested for drops", () => {
	const c = classify({ drops: [{ category: "zone", area: 1637, method: "fishing" }, { category: "zone", area: 1, method: "fishing" }] },
		data().sources, null, new Map([[1, "Dun Morogh"], [1637, "Orgrimmar"]]));
	assert.equal(c.note, "Fishing in Dun Morogh.");
});

test("a sold recipe that also drops says so", () => {
	assert.match(one({ vendors: [4], drops: [{ category: "world", levels: [5, 15] }] }), /Buy .*Also: World drop/);
});

test("a vendor known only to Wowhead fills a recipe without a source", () => {
	const d = data();
	const lua = render(list([300, 300, "Set Piece", 7001]), d, AREAS, { vendors: new Map([[300, 40]]) }).files["Guides.lua"];
	assert.match(lua, /Ally Vendor.*may need a quest first/);
	assert.match(lua, /t = "buy", item = 7001/);
});

test("a vendor in a Horde home zone is left out when another sells it", () => {
	const d = data();
	d.sources.set(7, { kind: "npc", id: 70, name: "Far Seller", places: [{ area: 85, map: 1420, pins: [83, 68] }] });
	const c = classify({ vendors: [7, 4] }, d.sources, null, AREAS);
	assert.deepEqual(c.candidates.map(x => x.npc), [40]);
	assert.doesNotMatch(c.note, /Far Seller/);
	assert.equal(classify({ vendors: [7] }, d.sources, null, AREAS).candidates.length, 1);
});

test("a reputation recipe points to Polestar's guide, when there is one", () => {
	const needs = f => one({ vendors: [4] }, undefined, { reputation: new Map([[200, `${f} - Honored`]]) });
	assert.match(needs("Timbermaw Hold"), /Farm it with Polestar's Timbermaw Hold reputation guide\./);
	assert.doesNotMatch(needs("Barkskin Burrow"), /reputation guide/);
});

const pack = () => source(list([2385, 10, "Brown Linen Vest"], [103, 75, "Green Bag", 4292], [102, 280, "Rare Thing"]), data(), AREAS);

test("source pack: pack.json matches the guide's id and the tag version", () => {
	const meta = JSON.parse(pack()["pack.json"]);
	assert.equal(meta.id, "brink-tailoring");
	assert.equal(meta.version, "1.0.2");
	assert.equal(meta.license, "MIT");
});

test("source guides have the required header and are Alliance only", () => {
	const files = pack();
	for (const id of ["trainer", "vendor", "drops"]) {
		const text = files[`guides/${id}.guide`];
		assert.match(text, new RegExp(`^guide brink-tailoring/${id}\\ntitle .+\\nfaction Alliance\\n`));
		assert.match(text, /\nlevels 1-60\nzone Stormwind City\n/);
	}
});

test("source steps: knows condition, learn line, vendor buys first", () => {
	const files = pack();
	assert.match(files["guides/trainer.guide"], /\nstep Brown Linen Vest \(10\)\n  tip [^\n]+\n  when !knows 2385\n  learn 2385 "Brown Linen Vest"\n/);
	assert.match(files["guides/vendor.guide"], /\n  buy 4292 "Pattern: Green Bag" npc 40\n  learn 103 "Green Bag"\n/);
});

test("source steps: a named seller sets the step's zone to the seller's map", () => {
	const text = pack()["guides/vendor.guide"];
	assert.match(text, /\n  zone map 1429\n(  [^\n]+\n)*?  buy 4292 /);
});

test("a hand-checked source puts a recipe without data into its guide, with no arrow target", () => {
	const manual = new Map([[100, ["drop", "Boss drop: Molten Core."]]]);
	const files = source(list([100, 5, "Horde Thing"]), data(), AREAS, { manual });
	assert.match(files["guides/drops.guide"], /\n  tip Boss drop: Molten Core\.\n  when !knows 100\n  learn 100 "Horde Thing"\n/);
	assert.match(render(list([100, 5, "Horde Thing"]), data(), AREAS, { manual }).files["Guides.lua"], /Boss drop: Molten Core\./);
});
