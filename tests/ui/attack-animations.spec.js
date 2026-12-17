import { test, expect, api } from "../support/fixtures";
import { dropActor, selectToken, targetToken, useModuleTool } from "../support/pages/canvas";
import { dismissPermanentNotifications, openActorSheet, rollItem } from "../support/pages/sheets";
import { idOf, readModuleFlag, setModuleFlag } from "../support/flags";
import { recordNotifications } from "../system/support/console-guard";

/**
 * Attack animations: configured from the module's scene controls - one for a weapon on a given
 * actor, and one for every item whose name matches, on any actor - and played when an attack is
 * rolled.
 *
 * Playing them needs the JB2A module, which the tests turn on for themselves where it is installed.
 */

const BY_ACTOR = "#ffg-star-wars-enhancements-attack-animation-configure";
const BY_NAME = "#ffg-star-wars-enhancements-custom-attack-animation-configure";
const GLOBAL = "(global value)";
const JB2A = "JB2A_DnD5e";
const GRENADE = {
    name: "grenade",
    animation: "grenade.webm",
    animation_count: "1-1",
    focus_target: true,
    sound: "boom.wav",
};
const MISSILE = {
    name: "missile",
    animation: "missile.webm",
    animation_count: "2",
    focus_target: false,
    sound: "whoosh.wav",
};

/** An actor carrying a weapon. Returns both. */
async function armed(page, world, label = "gunner") {
    const actor = await world.actor({ actor: "character", label });
    const weapon = await api.createItemOnActor(page, actor, { name: `${label}'s blaster`, type: "weapon" });
    return { actor, weapon };
}

/** Open the per-actor dialog, on one actor's weapon. */
async function openByActor(page, actor, weapon) {
    await useModuleTool(page, "Attack Animation For Item On Specific Actor");
    const dialog = page.locator(BY_ACTOR);
    await dialog.locator('select[name="actor"]').selectOption(idOf(actor));
    await dialog.locator('select[name="item"]').selectOption(idOf(weapon));
    return dialog;
}

/** Open the by-name dialog. */
async function openByName(page) {
    await useModuleTool(page, "Attack Animation For Item On Any Actor");
    const dialog = page.locator(BY_NAME);
    await expect(dialog).toBeVisible();
    return dialog;
}

/** A notification on screen. */
const notice = (page, text) => page.locator("#notifications .notification", { hasText: text });

/** One of the module's settings. */
const setting = (page, key) => page.evaluate((key) => game.settings.get("ffg-star-wars-enhancements", key), key);

/** The by-name entries saved in the world. */
function savedEntries(page) {
    return page.evaluate(() => game.settings.get("ffg-star-wars-enhancements", "attack-animation-custom-entries"));
}

test.beforeEach(async ({ page, world }) => {
    await world.scene();
    await dismissPermanentNotifications(page);
});

test.describe("for a weapon on a specific actor", () => {
    test("a weapon without its own animation shows the global one", async ({ page, world }) => {
        const { actor, weapon } = await armed(page, world);
        const dialog = await openByActor(page, actor, weapon);

        await expect(dialog.locator('[name="animation_file"]')).toHaveValue(GLOBAL);
        await expect(dialog.locator('[name="animation_count"]')).toHaveValue(GLOBAL);
        await expect(dialog.locator('[name="sound_file"]')).toHaveValue(GLOBAL);
    });

    test("a weapon gets its own animation, and the dialog shows it next time", async ({ page, world }) => {
        const { actor, weapon } = await armed(page, world);
        const dialog = await openByActor(page, actor, weapon);
        await dialog.locator('[name="animation_file"]').fill("blast.webm");
        await dialog.locator('[name="animation_count"]').fill("1-3");
        await dialog.locator('[name="sound_file"]').fill("pew.wav");
        await dialog.getByRole("button", { name: "Set Custom Data" }).click();

        await expect(notice(page, "Set custom animation data!")).toBeVisible();
        const flag = { animation_file: "blast.webm", animation_count: "1-3", sound_file: "pew.wav" };
        await expect.poll(() => readModuleFlag(page, weapon, "attack-animation")).toEqual(flag);

        await dialog.locator(".header-button.close").click();
        const again = await openByActor(page, actor, weapon);
        await expect(again.locator('[name="animation_file"]')).toHaveValue("blast.webm");
        await expect(again.locator('[name="animation_count"]')).toHaveValue("1-3");
        await expect(again.locator('[name="sound_file"]')).toHaveValue("pew.wav");
    });

    test("Reset puts a weapon back on the global animation", async ({ page, world }) => {
        const { actor, weapon } = await armed(page, world);
        const flag = { animation_file: "blast.webm", animation_count: "1", sound_file: "pew.wav" };
        await setModuleFlag(page, weapon, "attack-animation", flag);
        const dialog = await openByActor(page, actor, weapon);
        await expect(dialog.locator('[name="animation_file"]')).toHaveValue("blast.webm");

        await dialog.getByRole("button", { name: "Reset" }).click();

        await expect(notice(page, "Custom animation was removed")).toBeVisible();
        await expect.poll(() => readModuleFlag(page, weapon, "attack-animation")).toBeNull();
        await expect(dialog.locator('[name="animation_file"]')).toHaveValue(GLOBAL);
    });

    test("only armed actors are listed, and player characters are marked", async ({ page, world }) => {
        const { actor } = await armed(page, world, "gunner");
        const pc = await armed(page, world, "hero");
        const unarmed = await world.actor({ actor: "character", label: "pacifist" });
        const player = await page.evaluate(() => game.users.find((u) => !u.isGM).id);
        await api.update(page, pc.actor, { [`ownership.${player}`]: 3 });

        await useModuleTool(page, "Attack Animation For Item On Specific Actor");
        const actors = page.locator(`${BY_ACTOR} select[name="actor"]`);
        const name = (uuid) => api.read(page, uuid, "name");
        await expect(actors.locator(`option[value="${idOf(actor)}"]`)).toHaveText(await name(actor));
        await expect(actors.locator(`option[value="${idOf(pc.actor)}"]`)).toHaveText(`${await name(pc.actor)} (PC)`);
        await expect(actors.locator(`option[value="${idOf(unarmed)}"]`)).toHaveCount(0);
    });

    test("choosing another actor lists that actor's weapons", async ({ page, world }) => {
        const first = await armed(page, world, "first");
        const second = await armed(page, world, "second");
        const dialog = await openByActor(page, first.actor, first.weapon);

        await dialog.locator('select[name="actor"]').selectOption(idOf(second.actor));
        const items = dialog.locator('select[name="item"] option');
        await expect(items).toHaveCount(1);
        await expect(items).toHaveAttribute("value", idOf(second.weapon));
    });
});

test.describe("for every item with a name", () => {
    test("the saved entries are listed, with a new one to add", async ({ page, world }) => {
        await world.setModuleSetting("attack-animation-custom-entries", [GRENADE, MISSILE]);
        const dialog = await openByName(page);

        const options = dialog.locator('select[name="item"] option');
        await expect(options).toHaveText(["grenade", "missile", "[new item]"]);
        await expect(dialog.locator('[name="item_name"]')).toHaveValue("grenade");
        await expect(dialog.locator('[name="custom_animation_file"]')).toHaveValue("grenade.webm");
        await expect(dialog.locator('[name="animation_count"]')).toHaveValue("1-1");
        await expect(dialog.locator('[name="custom_sound_file"]')).toHaveValue("boom.wav");
        await expect(dialog.locator('[name="custom_focus_target"]')).toBeChecked();

        await dialog.locator('select[name="item"]').selectOption({ label: "missile" });
        await expect(dialog.locator('[name="item_name"]')).toHaveValue("missile");
        await expect(dialog.locator('[name="custom_focus_target"]')).not.toBeChecked();
    });

    test("a new entry is saved once committed, its count kept as written", async ({ page, world }) => {
        await world.setModuleSetting("attack-animation-custom-entries", [GRENADE]);
        const dialog = await openByName(page);
        await dialog.locator('select[name="item"]').selectOption({ label: "[new item]" });
        await dialog.locator('[name="item_name"]').fill("missile");
        await dialog.locator('[name="custom_animation_file"]').fill("missile.webm");
        await dialog.locator('[name="animation_count"]').fill("2");
        await dialog.locator('[name="custom_sound_file"]').fill("whoosh.wav");
        await dialog.locator('[name="custom_focus_target"]').setChecked(false);
        await dialog.getByRole("button", { name: "Update Selected Entry" }).click();

        await expect(dialog.locator('select[name="item"]')).toHaveValue("1");
        // nothing is saved until the changes are committed
        expect(await savedEntries(page)).toEqual([GRENADE]);

        await dialog.getByRole("button", { name: "Commit Changes" }).click();
        await expect.poll(() => savedEntries(page)).toEqual([GRENADE, MISSILE]);
    });

    test("an entry can be changed", async ({ page, world }) => {
        await world.setModuleSetting("attack-animation-custom-entries", [GRENADE, MISSILE]);
        const dialog = await openByName(page);
        await dialog.locator('select[name="item"]').selectOption({ label: "missile" });
        await dialog.locator('[name="animation_count"]').fill("1-4");
        await dialog.getByRole("button", { name: "Update Selected Entry" }).click();
        await dialog.getByRole("button", { name: "Commit Changes" }).click();

        await expect.poll(() => savedEntries(page)).toEqual([GRENADE, { ...MISSILE, animation_count: "1-4" }]);
    });

    test("an entry can be deleted", async ({ page, world }) => {
        await world.setModuleSetting("attack-animation-custom-entries", [GRENADE, MISSILE]);
        const dialog = await openByName(page);
        await dialog.getByRole("button", { name: "Delete Selected Entry" }).click();

        await expect(dialog.locator('select[name="item"] option')).toHaveText(["missile", "[new item]"]);
        await dialog.getByRole("button", { name: "Commit Changes" }).click();
        await expect.poll(() => savedEntries(page)).toEqual([MISSILE]);
    });
});

test("both dialogs work while open together", async ({ page, world }) => {
    await world.setModuleSetting("attack-animation-custom-entries", [GRENADE]);
    const first = await armed(page, world, "first");
    const second = await armed(page, world, "second");
    const byActor = await openByActor(page, first.actor, first.weapon);
    const byName = await openByName(page);
    await expect(byName.locator('[name="item_name"]')).toHaveValue("grenade");

    await byActor.locator('select[name="actor"]').selectOption(idOf(second.actor));
    await expect(byActor.locator('select[name="item"]')).toHaveValue(idOf(second.weapon));
    await expect(byActor.locator('[name="animation_file"]')).toHaveValue(GLOBAL);
});

test.describe("playing", () => {
    /** Turn on JB2A and the animations, which reloads the page each time. */
    test.beforeEach(async ({ page, world }) => {
        // the two reloads, the tokens and the roll leave too little of the usual time
        test.slow();
        test.skip(!(await world.hasModule(JB2A)), "JB2A is not installed in this Foundry");
        await world.setModuleActive(JB2A, true);
        await world.setModuleSetting("attack-animation-enable", true);
        await dismissPermanentNotifications(page);
    });

    /**
     * An attacker and a target on the scene, the attacker selected and the target targeted, and a
     * record kept of every animation played from then on.
     *
     * The animations are recorded, not played: drawing them is FXMaster's work, and a video of
     * its left on the canvas now and then makes Foundry throw as the test's scene is taken down.
     */
    async function standoff(page, world, label = "gunner") {
        const attacker = await armed(page, world, label);
        const target = await world.actor({ actor: "character", label: "target" });
        const attackerId = await dropActor(page, attacker.actor);
        const targetId = await dropActor(page, target);
        await selectToken(page, attackerId);
        await targetToken(page, targetId);
        await page.evaluate(() => {
            window.__played = [];
            canvas.specials.playVideo = async (config) => {
                window.__played.push({ file: config.file, position: config.position });
            };
        });
        const centre = (id) => page.evaluate((id) => canvas.tokens.get(id).center, id);
        return { ...attacker, from: await centre(attackerId), at: await centre(targetId) };
    }

    /** Roll the attacker's weapon from their sheet. */
    async function attack(page, { actor, weapon }) {
        const sheet = await openActorSheet(page, actor);
        await rollItem(page, sheet, weapon);
    }

    const played = (page) => page.evaluate(() => window.__played);

    /** Whether Foundry serves the file, as it must for FXMaster to play it. */
    const served = (page, file) => page.evaluate(async (file) => (await fetch(file, { method: "HEAD" })).ok, file);

    test("an attack plays its skill's animation, from the attacker", async ({ page, world }) => {
        const fight = await standoff(page, world);
        const file = await setting(page, "attack-animation-ranged-light-animation");
        await attack(page, fight);

        await expect.poll(async () => (await played(page)).length).toBeGreaterThan(0);
        for (const shot of await played(page)) expect(shot).toEqual({ file, position: fight.from });
        expect(await served(page, file)).toBe(true);
    });

    test("a weapon's own animation plays as many times as it says", async ({ page, world }) => {
        const fight = await standoff(page, world);
        const file = await setting(page, "attack-animation-brawl-animation");
        const sound = await setting(page, "attack-animation-brawl-sound");
        const flag = { animation_file: file, animation_count: "3", sound_file: sound };
        await setModuleFlag(page, fight.weapon, "attack-animation", flag);
        await attack(page, fight);

        await expect.poll(async () => (await played(page)).length).toBe(3);
        for (const shot of await played(page)) expect(shot.file).toBe(file);
    });

    test("an item matching a by-name entry plays that entry, at the target", async ({ page, world }) => {
        const file = await setting(page, "attack-animation-brawl-animation");
        const sound = await setting(page, "attack-animation-brawl-sound");
        const entry = { name: "blaster", animation: file, animation_count: "2-2", focus_target: true, sound };
        await world.setModuleSetting("attack-animation-custom-entries", [entry]);
        const fight = await standoff(page, world);
        await attack(page, fight);

        await expect.poll(async () => (await played(page)).length).toBe(2);
        for (const shot of await played(page)) {
            expect(shot.file).toBe(file);
            // drawn around the target, a little off centre
            expect(Math.abs(shot.position.x - fight.at.x)).toBeLessThan(120);
            expect(Math.abs(shot.position.y - fight.at.y)).toBeLessThan(120);
        }
    });

    test("an attack without a target asks for one", async ({ page, world }) => {
        const attacker = await armed(page, world);
        await selectToken(page, await dropActor(page, attacker.actor));
        await attack(page, attacker);

        await expect(notice(page, "You must target at least one token")).toBeVisible();
    });
});

test("without JB2A, turning the animations on says they need it, and turns them back off", async ({ page, world }) => {
    const active = (id) => game.modules.get(id)?.active ?? false;
    test.skip(await page.evaluate(active, JB2A), "JB2A is enabled in this world");
    await world.setModuleSetting("attack-animation-enable", true);

    const dialog = page.locator(".dialog", { hasText: "JB2A (free or Patreon) is not loaded" });
    await expect(dialog).toBeVisible();
    // turning the setting off reloads the page
    const reloaded = page.waitForEvent("load");
    await dialog.getByRole("button", { name: "Ok" }).click();
    await reloaded;
    await page.waitForFunction(() => window.game?.ready === true);
    await recordNotifications(page);
    expect(await setting(page, "attack-animation-enable")).toBe(false);
});
