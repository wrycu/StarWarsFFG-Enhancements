import { test, expect, api, MODULE_ID } from "../support/fixtures";
import { useModuleTool } from "../support/pages/canvas";
import { dismissPermanentNotifications, showSidebarTab } from "../support/pages/sheets";
import { idOf } from "../support/flags";

/**
 * The shop: a vendor created from the module's scene controls, stocked by a player character
 * rolling to find each item, and the vendor's sheet where the GM manages that stock.
 *
 * The stock comes from a compendium each test fills itself, and the shopper carries automatic
 * successes on both shopping skills, so every roll finds its item.
 */

const CREATOR = "#ffg-star-wars-enhancements-shop-generator-create";
const GENERATOR = "#ffg-star-wars-enhancements-shop-generator-setup";
const SHOP_TYPES = ["general", "armor", "gear", "weapon"];

// Every item found is a roll, and a fetch from the compendium.
// Three times the usual time, so it scales with CI's longer timeout.
test.beforeEach(() => test.slow());

let pack;
let names = 0;
const unique = (label) => `${label}-${process.pid.toString(36)}-${(names++).toString(36)}`;

/** A gear item for the compendium. */
const gear = (name, { price = 100, rarity = 0, restricted = false, tags = [] } = {}) => ({
    name,
    type: "gear",
    system: { price: { value: price }, rarity: { value: rarity, isrestricted: restricted }, metadata: { tags } },
});

/** Fill this test's compendium, and point every kind of shop at it. */
async function stock(page, world, items) {
    for (const item of items) await api.createInPack(page, pack, item);
    for (const type of SHOP_TYPES) await world.setModuleSetting(`${type}_shop_compendiums`, pack);
}

/** A character a player owns - the only kind the shop lets roll - who finds whatever they look for. */
async function shopper(page, world) {
    const sure = { rank: 2, success: 10 };
    const overrides = { characteristics: { Presence: { value: 3 } }, skills: { Negotiation: sure, Streetwise: sure } };
    const actor = await world.actor({ actor: "character", label: "shopper", actorOverrides: overrides });
    const player = await world.player();
    await api.update(page, actor, { [`ownership.${player}`]: 3 });
    return api.read(page, actor, "name");
}

/** Create a vendor from the scene controls. Returns it, and the generator that opens for it. */
async function createVendor(page) {
    const name = unique("vendor");
    await useModuleTool(page, "Shop Generator");
    const creator = page.locator(CREATOR);
    await creator.locator('input[name="actor_name"]').fill(name);
    await creator.locator('button[type="submit"]').click();

    const generator = page.locator(GENERATOR);
    await expect(generator).toBeVisible();
    const vendor = await page.evaluate((name) => game.actors.getName(name)?.uuid, name);
    return { vendor, generator };
}

/**
 * Fill in the generator and stock the shop. Each option names the form field it sets; a count
 * of items sets both the least and the most the shop may have.
 */
async function generate(page, generator, { items, shopperName, ...fields }) {
    const values = { min_item_count: items, max_item_count: items, ...fields };
    for (const [name, value] of Object.entries(values)) {
        const field = generator.locator(`[name="${name}"]`);
        const tag = await field.evaluate((el) => el.tagName);
        if (tag === "SELECT") await field.selectOption(String(value));
        else if ((await field.getAttribute("type")) === "checkbox") await field.setChecked(Boolean(value));
        else await field.fill(String(value));
    }
    if (shopperName) await generator.locator('select[name="shop_actor"]').selectOption({ label: shopperName });
    await generator.locator('button[type="submit"]').click();
    // the form stays up until every roll has been made and the stock is on the vendor
    await expect(generator).toHaveCount(0, { timeout: 20_000 });
}

/** Open a vendor from the Actors directory. */
async function openVendor(page, vendor) {
    await showSidebarTab(page, "actors");
    await page.locator(`#actors .directory-item[data-entry-id="${idOf(vendor)}"] .entry-name`).click();
    const sheet = page.locator(`[id$="-Actor-${idOf(vendor)}"]`);
    await expect(sheet).toBeVisible();
    return sheet;
}

/** The stock rows on a vendor sheet. */
const rows = (sheet) => sheet.locator("tr.item");

/** What a vendor stocks, by name: the price asked and the dice rolled to find it. */
function stockOf(page, vendor) {
    return page.evaluate(
        async ({ vendor, id }) => {
            const actor = await fromUuid(vendor);
            const flagged = actor.getFlag(id, "vendor-data")?.items ?? {};
            const out = {};
            for (const item of actor.items) out[item.name] = flagged[item.name] ?? {};
            return out;
        },
        { vendor, id: MODULE_ID }
    );
}

test.beforeEach(async ({ page, world }) => {
    pack = (await api.ensurePack(page, unique("qa-shop"))).pack;
    await world.scene();
    await dismissPermanentNotifications(page);
});

test.afterEach(async ({ page }) => {
    await api.deletePack(page, pack);
});

test("a new vendor is stocked from the compendium, at list price", async ({ page, world }) => {
    await stock(page, world, [gear("Comlink", { price: 25 }), gear("Medpac", { price: 400 })]);
    const shopperName = await shopper(page, world);
    const { vendor, generator } = await createVendor(page);
    await generate(page, generator, { items: 2, shopperName });

    const sheet = await openVendor(page, vendor);
    await expect(rows(sheet)).toHaveCount(2);
    await expect(sheet.locator('tr.item[data-item-name="Comlink"]')).toHaveAttribute("data-item-price", "25");
    await expect(sheet.locator('tr.item[data-item-name="Medpac"]')).toHaveAttribute("data-item-price", "400");
});

test("prices follow the vendor's markup and the location", async ({ page, world }) => {
    await stock(page, world, [gear("Medpac", { price: 100 })]);
    const shopperName = await shopper(page, world);
    const { vendor, generator } = await createVendor(page);
    // half again the price, in the Outer Rim where things cost double
    await generate(page, generator, { items: 1, shopperName, shop_base_price: 150, shop_location: "plus_two" });

    const sheet = await openVendor(page, vendor);
    await expect(sheet.locator('tr.item[data-item-name="Medpac"]')).toHaveAttribute("data-item-price", "300");
});

test("the shopper rolls their Negotiation pool to find an item", async ({ page, world }) => {
    await stock(page, world, [gear("Comlink")]);
    const shopperName = await shopper(page, world);
    const { vendor, generator } = await createVendor(page);
    await generate(page, generator, { items: 1, shopperName });

    await expect.poll(async () => Object.keys(await stockOf(page, vendor)).length).toBe(1);
    const found = await stockOf(page, vendor);
    // Presence 3 and two ranks: three dice, two of them upgraded
    expect(found["Comlink"].dice_string).toBe("2dp+1da");
});

test("a rarer item is harder to find", async ({ page, world }) => {
    await stock(page, world, [gear("Ration pack", { rarity: 0 }), gear("Holocron", { rarity: 6 })]);
    const shopperName = await shopper(page, world);
    const { vendor, generator } = await createVendor(page);
    await generate(page, generator, { items: 2, shopperName });

    await expect.poll(async () => Object.keys(await stockOf(page, vendor)).length).toBe(2);
    const found = await stockOf(page, vendor);
    // rarity 6 is three difficulty dice; rarity 0 is none
    expect(found["Holocron"].dice_string).toContain("3di");
    expect(found["Ration pack"].dice_string).not.toContain("di");
});

test("restricted items are only stocked by a shady vendor", async ({ page, world }) => {
    await stock(page, world, [gear("Spice", { restricted: true }), gear("Caf", {})]);
    const shopperName = await shopper(page, world);
    const { vendor, generator } = await createVendor(page);
    await generate(page, generator, { items: 1, shopperName, shady: false });
    await expect.poll(async () => Object.keys(await stockOf(page, vendor))).toEqual(["Caf"]);

    const sheet = await openVendor(page, vendor);
    await sheet.locator(".refresh").click();
    const again = page.locator(GENERATOR);
    await generate(page, again, { items: 2, shopperName, shady: true });
    await expect.poll(async () => Object.keys(await stockOf(page, vendor)).sort()).toEqual(["Caf", "Spice"]);
    await expect(sheet.locator('tr.item[data-item-name="Spice"]')).toContainText("(R)");
});

test("only items within the price range and with the right tags are stocked", async ({ page, world }) => {
    await stock(page, world, [
        gear("Cheap blaster", { price: 50, tags: ["Blaster"] }),
        gear("Blaster", { price: 500, tags: ["Blaster"] }),
        gear("Fancy blaster", { price: 5000, tags: ["Blaster"] }),
        gear("Illegal blaster", { price: 500, tags: ["Blaster", "Contraband"] }),
        gear("Toolkit", { price: 500, tags: ["Tools"] }),
    ]);
    const shopperName = await shopper(page, world);
    const { vendor, generator } = await createVendor(page);
    const filters = {
        min_price: 100,
        max_price: 1000,
        tags_must_contain: "blaster",
        tags_must_not_contain: "contraband",
    };
    await generate(page, generator, { items: 1, shopperName, ...filters });

    await expect.poll(async () => Object.keys(await stockOf(page, vendor))).toEqual(["Blaster"]);
});

test("a shop that cannot be filled stocks what it found, and says so", async ({ page, world }) => {
    await stock(page, world, [gear("Comlink"), gear("Medpac")]);
    const shopperName = await shopper(page, world);
    const { vendor, generator } = await createVendor(page);
    await generate(page, generator, { items: 5, shopperName });

    await expect(page.locator("#notifications .notification.warning", { hasText: "Only 2 of the 5" })).toBeVisible();
    await expect.poll(async () => Object.keys(await stockOf(page, vendor)).sort()).toEqual(["Comlink", "Medpac"]);
});

test("restocking remembers the settings, and replaces the stock unless asked to keep it", async ({ page, world }) => {
    await stock(page, world, [gear("Comlink"), gear("Medpac"), gear("Glow rod")]);
    const shopperName = await shopper(page, world);
    const { vendor, generator } = await createVendor(page);
    await generate(page, generator, { items: 1, shopperName, shop_base_price: 120, shop_location: "plus_one" });
    await expect.poll(async () => Object.keys(await stockOf(page, vendor)).length).toBe(1);

    const sheet = await openVendor(page, vendor);
    await sheet.locator(".refresh").click();
    const again = page.locator(GENERATOR);
    await expect(again.locator('[name="shop_base_price"]')).toHaveValue("120");
    await expect(again.locator('[name="shop_location"]')).toHaveValue("plus_one");
    await expect(again.locator('[name="max_item_count"]')).toHaveValue("1");

    // replaced: still one item, though not necessarily a different one
    await generate(page, again, { items: 1, shopperName });
    await expect.poll(async () => Object.keys(await stockOf(page, vendor)).length).toBe(1);

    // kept: the old stock stays, and two more join it
    const kept = Object.keys(await stockOf(page, vendor));
    await sheet.locator(".refresh").click();
    await generate(page, page.locator(GENERATOR), { items: 2, shopperName, keep_existing: true });
    await expect.poll(async () => Object.keys(await stockOf(page, vendor)).length).toBeGreaterThanOrEqual(2);
    expect(Object.keys(await stockOf(page, vendor))).toEqual(expect.arrayContaining(kept));
});

test("the GM can take an item off the shelf", async ({ page, world }) => {
    await stock(page, world, [gear("Comlink"), gear("Medpac")]);
    const shopperName = await shopper(page, world);
    const { vendor, generator } = await createVendor(page);
    await generate(page, generator, { items: 2, shopperName });

    const sheet = await openVendor(page, vendor);
    await expect(rows(sheet)).toHaveCount(2);
    await sheet.locator('tr.item[data-item-name="Comlink"] .item-remove').click();
    await expect(rows(sheet)).toHaveCount(1);
    await expect.poll(async () => Object.keys(await stockOf(page, vendor))).toEqual(["Medpac"]);
});

test("without a player character to shop, it says so", async ({ page, world }) => {
    await stock(page, world, [gear("Comlink")]);
    const { vendor, generator } = await createVendor(page);
    const choices = generator.locator('select[name="shop_actor"] option');
    test.skip((await choices.count()) > 0, "this world has player characters of its own to shop with");

    await generator.locator('button[type="submit"]').click();
    await expect(page.locator("#notifications .notification.warning", { hasText: "player-owned" })).toBeVisible();
    expect(await stockOf(page, vendor)).toEqual({});
});
