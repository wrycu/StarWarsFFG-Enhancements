import { test, expect, api, MODULE_ID } from "../support/fixtures";
import { dropActor, openTokenSheet, viewScene } from "../support/pages/canvas";
import {
    dismissPermanentNotifications,
    enterValue,
    openActorSheet,
    showSheetTab,
    showSidebarTab,
} from "../support/pages/sheets";

/**
 * The status icons the module keeps on tokens - Adversary ranks, the size of a minion group, the
 * stimpacks a character has used - and the strain reminder when a character joins combat.
 *
 * The icons are effects on the token's actor, and Status Icon Counters draws the number on them.
 */

const ICONS = {
    adversary: "talent-checker-status",
    minions: "minionsize-sync-status",
    defeated: "minionsize-sync-status-zero",
    stimpacks: "stimpack-sync-status",
};

/**
 * The number drawn on one of a token's icons: null when the token shows no such icon, 1 when it shows
 * the icon with no number on it (Status Icon Counters leaves a count of 1 unwritten).
 *
 * Read off the canvas, not the effect, so an effect Foundry does not draw counts as no icon.
 */
function iconCount(page, tokenId, icon) {
    return page.evaluate(
        ({ tokenId, id, setting }) => {
            const token = canvas.tokens.get(tokenId);
            const img = game.settings.get(id, setting);
            // Status Icon Counters names each icon's sprite after its image
            const sprite = token?.effects.children.find((c) => c.isSprite && c.name === img);
            if (!sprite) return null;
            // and writes the count at the icon's bottom right corner
            const corner = { x: sprite.x + sprite.width, y: sprite.y + sprite.height };
            const near = (t) => Math.hypot(t.x - corner.x, t.y - corner.y) < sprite.width / 2;
            const text = token.effectCounters?.children.find((t) => t.text !== undefined && near(t));
            return text ? Number(text.text) : 1;
        },
        { tokenId, id: MODULE_ID, setting: ICONS[icon] }
    );
}

/** How many of one icon a token shows: an icon drawn twice is two effects where there should be one. */
function iconsShown(page, tokenId, icon) {
    return page.evaluate(
        ({ tokenId, id, setting }) => {
            const img = game.settings.get(id, setting);
            const sprites = canvas.tokens.get(tokenId)?.effects.children ?? [];
            return sprites.filter((c) => c.isSprite && c.name === img).length;
        },
        { tokenId, id: MODULE_ID, setting: ICONS[icon] }
    );
}

/** A character who has the Adversary talent. */
async function adversary(world, ranks) {
    const actor = await world.actor({ actor: "character", label: "adversary" });
    const talent = { type: "talent", name: "Adversary", system: { ranks: { ranked: true, current: ranks } } };
    await api.createItemOnActor(world.page, actor, talent);
    return actor;
}

/** A minion group of three, four wounds apiece. */
function minions(world) {
    return world.actor({
        actor: "minion",
        label: "minions",
        actorOverrides: { quantity: { max: 3 }, unit_wounds: { value: 4 } },
    });
}

test.beforeEach(async ({ page, world }) => {
    await world.scene();
    await dismissPermanentNotifications(page);
});

test.describe("Adversary", () => {
    test.beforeEach(async ({ world }) => {
        await world.setModuleSetting("talent-checker-enable", true);
    });

    test("a token dropped on the scene shows its Adversary ranks", async ({ page, world }) => {
        const token = await dropActor(page, await adversary(world, 2));
        await expect.poll(() => iconCount(page, token, "adversary")).toBe(2);
    });

    test("a token without the talent gets no icon", async ({ page, world }) => {
        const token = await dropActor(page, await world.actor({ actor: "character", label: "plain" }));
        await expect.poll(() => iconCount(page, token, "adversary")).toBeNull();
    });

    test("with the feature off, nothing is marked", async ({ page, world }) => {
        await world.setModuleSetting("talent-checker-enable", false);
        const token = await dropActor(page, await adversary(world, 2));
        await page.waitForTimeout(500);
        expect(await iconCount(page, token, "adversary")).toBeNull();
    });
});

test.describe("minion group size", () => {
    test.beforeEach(async ({ world }) => {
        await world.setModuleSetting("minionsize-sync-enable", true);
    });

    test("a group dropped on the scene shows how many are in it", async ({ page, world }) => {
        const token = await dropActor(page, await minions(world));
        await expect.poll(() => iconCount(page, token, "minions")).toBe(3);
        expect(await iconCount(page, token, "defeated")).toBeNull();
    });

    test("wounding the group counts it down, to the defeated icon", async ({ page, world }) => {
        const group = await minions(world);
        const token = await dropActor(page, group);
        await expect.poll(() => iconCount(page, token, "minions")).toBe(3);

        const sheet = await openTokenSheet(page, token, group);
        const wounds = sheet.locator('input[name="data.stats.wounds.value"]');

        // past the first minion's four wounds: two left
        await enterValue(wounds, 5);
        await expect.poll(() => iconCount(page, token, "minions")).toBe(2);

        // one left is a lone minion, which carries no count
        await enterValue(wounds, 9);
        await expect.poll(() => iconCount(page, token, "minions")).toBeNull();
        expect(await iconCount(page, token, "defeated")).toBeNull();

        await enterValue(wounds, 13);
        await expect.poll(() => iconCount(page, token, "defeated")).toBe(1);
        expect(await iconCount(page, token, "minions")).toBeNull();

        // healed back up, the group returns and the defeated icon goes
        await enterValue(wounds, 0);
        await expect.poll(() => iconCount(page, token, "minions")).toBe(3);
        expect(await iconCount(page, token, "defeated")).toBeNull();
    });

    test("two groups from one actor are counted apart", async ({ page, world }) => {
        const group = await minions(world);
        const first = await dropActor(page, group);
        const second = await dropActor(page, group);
        await expect.poll(() => iconCount(page, second, "minions")).toBe(3);

        const sheet = await openTokenSheet(page, second, group);
        await enterValue(sheet.locator('input[name="data.stats.wounds.value"]'), 5);
        await expect.poll(() => iconCount(page, second, "minions")).toBe(2);
        expect(await iconCount(page, first, "minions")).toBe(3);
    });

    test("with the feature off, nothing is marked", async ({ page, world }) => {
        await world.setModuleSetting("minionsize-sync-enable", false);
        const token = await dropActor(page, await minions(world));
        await page.waitForTimeout(500);
        expect(await iconCount(page, token, "minions")).toBeNull();
    });
});

test.describe("stimpacks", () => {
    /** Use stimpacks from the medical box on a character sheet, checking the token's count each time. */
    async function useAndUndo(page, sheet, token) {
        await showSheetTab(sheet, "items");
        expect(await iconCount(page, token, "stimpacks")).toBeNull();

        const use = sheet.locator(".fa-plus-circle.medical");
        const undo = sheet.locator(".fa-minus-circle.medical");
        await use.click();
        await expect.poll(() => iconCount(page, token, "stimpacks")).toBe(1);
        await use.click();
        await expect.poll(() => iconCount(page, token, "stimpacks")).toBe(2);

        await undo.click();
        await expect.poll(() => iconCount(page, token, "stimpacks")).toBe(1);
        await undo.click();
        await expect.poll(() => iconCount(page, token, "stimpacks")).toBeNull();
    }

    test("a token's own stimpacks count up on it, and back down", async ({ page, world }) => {
        const character = await world.actor({ actor: "character", label: "patient" });
        const token = await dropActor(page, character);
        await useAndUndo(page, await openTokenSheet(page, token, character), token);
    });

    test("a character's stimpacks count on the token linked to them", async ({ page, world }) => {
        const character = await world.actor({ actor: "character", label: "patient" });
        await api.update(page, character, { "prototypeToken.actorLink": true });
        const token = await dropActor(page, character);
        await useAndUndo(page, await openActorSheet(page, character), token);
    });

    test("two tokens of one character show one count between them", async ({ page, world }) => {
        const character = await world.actor({ actor: "character", label: "patient" });
        await api.update(page, character, { "prototypeToken.actorLink": true });
        const tokens = [await dropActor(page, character), await dropActor(page, character)];
        const sheet = await openActorSheet(page, character);
        await showSheetTab(sheet, "items");

        const use = sheet.locator(".fa-plus-circle.medical");
        await use.click();
        await use.click();
        for (const token of tokens) {
            await expect.poll(() => iconCount(page, token, "stimpacks")).toBe(2);
            expect(await iconsShown(page, token, "stimpacks")).toBe(1);
        }
    });

    test("with the feature off, nothing is marked", async ({ page, world }) => {
        await world.setModuleSetting("stimpack-sync-enable", false);
        const character = await world.actor({ actor: "character", label: "patient" });
        const token = await dropActor(page, character);
        const sheet = await openTokenSheet(page, token, character);
        await showSheetTab(sheet, "items");

        await sheet.locator(".fa-plus-circle.medical").click();
        const uses = () => page.evaluate((id) => canvas.tokens.get(id).actor.system.stats.medical.uses, token);
        await expect.poll(uses).toBe(1);
        expect(await iconCount(page, token, "stimpacks")).toBeNull();
    });
});

test("viewing a scene marks the tokens already on it", async ({ page, world }) => {
    // placed while the features are off, so only viewing the scene can mark them
    await world.setModuleSetting("stimpack-sync-enable", false);
    const scene = await page.evaluate(() => canvas.scene.uuid);
    const veteran = await adversary(world, 3);
    await api.update(page, veteran, { "system.stats.medical.uses": 2 });
    const veteranToken = await api.addToken(page, scene, veteran);
    const groupToken = await api.addToken(page, scene, await minions(world));

    await world.setModuleSetting("talent-checker-enable", true);
    await world.setModuleSetting("minionsize-sync-enable", true);
    await world.setModuleSetting("stimpack-sync-enable", true);
    await world.scene("elsewhere");
    await viewScene(page, scene);

    await expect.poll(() => iconCount(page, veteranToken, "adversary")).toBe(3);
    await expect.poll(() => iconCount(page, veteranToken, "stimpacks")).toBe(2);
    await expect.poll(() => iconCount(page, groupToken, "minions")).toBe(3);
});

test.describe("strain reminder", () => {
    test.beforeEach(async ({ world }) => {
        await world.setModuleSetting("strain-reminder", true);
    });

    /** Bring a token into the encounter from its HUD, and return the chat log to read. */
    async function joinCombat(page, world, combatant) {
        const encounter = await world.encounter({ start: false, combatants: [] });
        const token = await world.addToken(encounter, combatant);
        await dismissPermanentNotifications(page);
        await api.toggleTokenCombat(page, encounter.scene, token);
        await expect.poll(() => page.evaluate(() => game.combat?.combatants.size)).toBe(1);
        await showSidebarTab(page, "chat");
        return { log: page.locator("#chat .chat-message"), name: await api.read(page, encounter.actors[0], "name") };
    }

    test("a character joining combat posts their strain", async ({ page, world }) => {
        const character = {
            actor: "character",
            label: "strained",
            actorOverrides: { stats: { strain: { value: 4 } } },
        };
        const { log, name } = await joinCombat(page, world, character);
        await expect(log.filter({ hasText: `${name} entered combat with 4 strain` })).toHaveCount(1);
    });

    test("a minion group joining combat posts nothing", async ({ page, world }) => {
        const { log } = await joinCombat(page, world, { actor: "minion", label: "grunts" });
        await page.waitForTimeout(500);
        await expect(log.filter({ hasText: "entered combat" })).toHaveCount(0);
    });

    test("with the feature off, nothing is posted", async ({ page, world }) => {
        await world.setModuleSetting("strain-reminder", false);
        const { log } = await joinCombat(page, world, { actor: "character", label: "calm" });
        await page.waitForTimeout(500);
        await expect(log.filter({ hasText: "entered combat" })).toHaveCount(0);
    });
});
