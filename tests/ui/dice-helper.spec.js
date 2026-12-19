import { test, expect, api } from "../support/fixtures";
import { showSidebarTab } from "../support/pages/sheets";

/**
 * The dice helper: a roll with advantage, threat, triumph or despair gets a follow-up chat
 * message with a button, and the button swaps in suggestions for spending the results.
 */

/**
 * Roll through the system's own roll class, the way a sheet does. The pool is one ability die,
 * held to its blank face, so `results` - added on top - is the whole outcome. Left to chance, the
 * die rolls an advantage often enough to make "nothing to spend" flaky. The flavor is what the
 * helper reads the skill from.
 */
async function roll(page, skillKey, results) {
    await page.evaluate(
        async ({ skillKey, results }) => {
            const skill = game.i18n.localize(skillKey);
            const roll = new game.ffg.RollFFG("1da", {}, results);

            // Foundry picks a face with ceil((1 - u) * faces); u just under 1 lands on face 1, the
            // blank side (CONFIG.FFG.ABILITY_RESULTS[1])
            const original = CONFIG.Dice.randomUniform;
            CONFIG.Dice.randomUniform = () => 0.99;
            try {
                await roll.evaluate();
            } finally {
                CONFIG.Dice.randomUniform = original;
            }
            await roll.toMessage({ flavor: `${game.i18n.localize("SWFFG.Rolling")} ${skill}...` });
        },
        { skillKey, results }
    );
}

const chat = (page) => page.locator("#chat .chat-log, #chat-log").first();

for (const skillKey of ["SWFFG.SkillsNameBrawl", "SWFFG.SkillsNameRangedLight"]) {
    test(`offers suggestions for a ${skillKey} roll with advantage`, async ({ page }) => {
        await showSidebarTab(page, "chat");
        await roll(page, skillKey, { advantage: 5 });

        const button = chat(page).locator(".effg-die-result").last();
        await expect(button).toBeVisible();
        await button.click();

        await expect(chat(page).locator(".dice_helper").last()).toContainText("for spending result");
    });
}

/**
 * The roll lands; give the helper the chance to follow it, then check it did not.
 */
async function expectNoFollowUp(page, before) {
    await expect.poll(() => api.countChatMessages(page)).toBe(before + 1);
    await page.waitForTimeout(500);
    expect(await api.countChatMessages(page)).toBe(before + 1);
}

test("stays quiet for a roll with nothing to spend", async ({ page }) => {
    await showSidebarTab(page, "chat");
    const before = await api.countChatMessages(page);
    await roll(page, "SWFFG.SkillsNameBrawl", { success: 2 });
    await expectNoFollowUp(page, before);
});

/*
 * Changes a world setting, but stays in the default run: the setting needs no reload, teardown
 * puts it back, and global setup switches it on again if a run was cut short.
 */
test("stays quiet when switched off", async ({ page, world }) => {
    await world.setModuleSetting("dice-helper", false);
    await showSidebarTab(page, "chat");
    const before = await api.countChatMessages(page);
    await roll(page, "SWFFG.SkillsNameBrawl", { advantage: 5 });
    await expectNoFollowUp(page, before);
});
