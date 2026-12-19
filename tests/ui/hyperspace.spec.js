import { test, expect } from "../support/fixtures";
import { useModuleTool } from "../support/pages/canvas";
import { dismissPermanentNotifications } from "../support/pages/sheets";

/**
 * The hyperspace transition: the players watch the jump into hyperspace, the jump out of it, or
 * both, and land on the scene the GM picked. Each jump is a scene with a video background.
 */

const PICKER = "#ffg-star-wars-enhancements-hyperspace-select";
const ENTER = "Hyperspace (Enter)";
const EXIT = "Hyperspace (Exit)";

// Each video plays for about seven seconds.
// Three times the usual time, so it scales with CI's longer timeout.
test.beforeEach(() => test.slow());

/**
 * The jump scenes, imported from the module's compendium when the world has none - the picker
 * offers them by these names. Teardown removes what was imported.
 */
async function jumpScenes(page) {
    return page.evaluate(
        async ({ names }) => {
            const pack = game.packs.get("ffg-star-wars-enhancements.ffg-sw-enhanced-scene-ideas");
            const index = await pack.getIndex();
            const ids = [];
            for (const name of names) {
                let scene = game.scenes.getName(name);
                scene ??= await game.scenes.importFromCompendium(pack, index.getName(name)._id);
                ids.push(scene.id);
            }
            return ids;
        },
        { names: [ENTER, EXIT] }
    );
}

/** Record the scenes drawn from here on, in order. */
async function watchScenes(page) {
    await page.evaluate(() => {
        window.__scenesViewed = [];
        // once per page: the page outlives the test, and a second hook would record every scene twice
        if (window.__watchingScenes) return;
        window.__watchingScenes = true;
        Hooks.on("canvasReady", (canvas) => window.__scenesViewed.push(canvas.scene.name));
    });
    return () => page.evaluate(() => window.__scenesViewed);
}

/** Open the picker from the module's scene controls. */
async function openPicker(page) {
    await useModuleTool(page, "Hyperspace Transition");
    const picker = page.locator(PICKER);
    await expect(picker).toBeVisible();
    return picker;
}

let target;

test.beforeEach(async ({ page, world }) => {
    await jumpScenes(page);
    target = await page.evaluate(async (uuid) => (await fromUuid(uuid)).name, await world.scene("destination"));
    await dismissPermanentNotifications(page);
});

test("the picker chooses the jump scenes by their names", async ({ page }) => {
    const [enter, exit] = await jumpScenes(page);
    const picker = await openPicker(page);
    await expect(picker.locator('select[name="hyperspace_enter"]')).toHaveValue(enter);
    await expect(picker.locator('select[name="hyperspace_exit"]')).toHaveValue(exit);
    await expect(picker.locator('select[name="transition_type"]')).toHaveValue("quick_jump");
});

for (const [type, label, jumps] of [
    ["quick_jump", "a quick jump", [ENTER, EXIT]],
    ["enter_hyperspace", "entering hyperspace", [ENTER]],
    ["exit_hyperspace", "leaving hyperspace", [EXIT]],
]) {
    test(`${label} plays ${jumps.join(" then ")}, and lands on the target`, async ({ page }) => {
        const picker = await openPicker(page);
        await picker.locator('select[name="transition_type"]').selectOption(type);
        await picker.locator('select[name="target_scene"]').selectOption({ label: target });
        const viewed = await watchScenes(page);
        await picker.locator('button[type="submit"]').click();
        await expect(picker).toHaveCount(0);

        await expect.poll(viewed, { timeout: 60_000 }).toEqual([...jumps, target]);
        await expect.poll(() => page.evaluate(() => canvas.scene.name)).toBe(target);
        // the loading bar is pushed off screen for the jump, and put back after
        await expect(page.locator("#loading")).not.toHaveCSS("left", "-10000px");
    });
}

test("without a target, it says so and stays put", async ({ page }) => {
    const picker = await openPicker(page);
    const viewed = await watchScenes(page);
    await picker.locator('button[type="submit"]').click();

    await expect(page.locator("#notifications .notification.warning:not(.permanent)")).toBeVisible();
    await expect(picker).toBeVisible();
    await page.waitForTimeout(1_000);
    expect(await viewed()).toEqual([]);
});
