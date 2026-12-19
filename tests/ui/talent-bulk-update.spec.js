import { test, expect, api, MODULE_ID } from "../support/fixtures";
import { readModuleFlag } from "../support/flags";
import { useModuleTool } from "../support/pages/canvas";
import { closeSheet, dismissPermanentNotifications } from "../support/pages/sheets";

/**
 * The bulk talent update: a GM tool in the module's scene controls that associates skills with
 * talents by name, across actors and compendiums, and keeps lists of targets as presets.
 * The tool only exists with a canvas, so this runs in the `canvas` project.
 */

const FLAG = "associatedSkill";
const SETTING_PRESET_LABEL = "talent-bulk-update-preset-compendium-label";

/** A name no other run has used, for packs the test has to find and remove by name. */
const fresh = (label) => `${label}-${Date.now().toString(36)}`;

/** Open the dialog from the scene controls, the way a GM does. */
async function openBulkUpdate(page, world) {
    await world.scene();
    await dismissPermanentNotifications(page);
    await useModuleTool(page, "Bulk update talent skill associations");
    const dialog = page.locator("#effg-talent-bulk-update");
    await expect(dialog).toBeVisible();
    return dialog;
}

/** Pick a target from the searchable list: type part of it, then click it. */
async function pickTarget(dialog, label, index = 0) {
    const row = dialog.locator(".effg-bulk-source-row").nth(index);
    await row.locator(".effg-bulk-source-search").fill(label);
    await row.locator(`.effg-bulk-source-option[data-label="${label}"]`).click();
}

/** A character with talents of the given labels. */
async function withTalents(world, labels) {
    const ctx = await world.build({ actor: "character", label: "bulk" });
    const talents = [];
    for (const label of labels) talents.push(await world.addItem(ctx, { item: "talent", label }));
    return { ctx, talents };
}

function notification(page, text) {
    return page.locator("#notifications .notification", { hasText: text });
}

test("associates a skill with the named talents on an actor", async ({ page, world }) => {
    const { ctx, talents } = await withTalents(world, ["first", "second", "unnamed"]);
    const [first, second, unnamed] = talents;

    const dialog = await openBulkUpdate(page, world);
    await pickTarget(dialog, `Actor: ${ctx.actorName}`);
    // Names match whatever their case
    await dialog.locator(".effg-bulk-talent-names").fill(`${first.itemName}\n${second.itemName.toUpperCase()}`);
    await dialog.locator(".effg-bulk-skill-select").selectOption("Brawl");
    await dialog.getByRole("button", { name: "Apply" }).click();

    await expect(notification(page, "2 talent(s) updated successfully.")).toBeVisible();
    expect(await readModuleFlag(page, first.item, FLAG)).toEqual(["Brawl"]);
    expect(await readModuleFlag(page, second.item, FLAG)).toEqual(["Brawl"]);
    expect(await readModuleFlag(page, unnamed.item, FLAG)).toBeNull();
});

test("a skill group button fills in the whole group", async ({ page, world }) => {
    const { ctx, talents } = await withTalents(world, ["fighter"]);

    const dialog = await openBulkUpdate(page, world);
    await pickTarget(dialog, `Actor: ${ctx.actorName}`);
    await dialog.locator(".effg-bulk-talent-names").fill(talents[0].itemName);
    const combat = dialog.locator(".effg-bulk-preset", { hasText: "Combat" });
    const skills = (await combat.getAttribute("data-skills")).split(",");
    await combat.click();
    await expect(dialog.locator(".effg-bulk-skill-select")).toHaveCount(skills.length);
    await dialog.getByRole("button", { name: "Apply" }).click();

    await expect(notification(page, "1 talent(s) updated successfully.")).toBeVisible();
    expect(await readModuleFlag(page, talents[0].item, FLAG)).toEqual(skills);
});

test("reaches talents in an actor's specialization tree", async ({ page, world }) => {
    const ctx = await world.build({
        actor: "character",
        item: "specialization",
        label: "bulk",
        talents: [{ name: "Bulk Tree Talent", attributes: [] }],
    });

    const dialog = await openBulkUpdate(page, world);
    await pickTarget(dialog, `Actor: ${ctx.actorName}`);
    await dialog.locator(".effg-bulk-talent-names").fill("Bulk Tree Talent");
    await dialog.locator(".effg-bulk-skill-select").selectOption("Melee");
    await dialog.getByRole("button", { name: "Apply" }).click();

    await expect(notification(page, "1 talent(s) updated successfully.")).toBeVisible();
    const flags = await page.evaluate(async (uuid) => {
        const spec = await fromUuid(uuid);
        return Object.values(spec.system.talents).find((t) => t.name === "Bulk Tree Talent").flags;
    }, ctx.item);
    expect(flags?.[MODULE_ID]?.[FLAG]).toEqual(["Melee"]);
});

test("reaches talents in a compendium", async ({ page, world }) => {
    const packName = fresh("qa-bulk-talents");
    const { pack } = await api.ensurePack(page, packName);
    try {
        const talent = await api.createInPack(page, pack, { type: "talent", name: "Bulk Pack Talent" });

        const dialog = await openBulkUpdate(page, world);
        await pickTarget(dialog, `Compendium: ${packName}`);
        await dialog.locator(".effg-bulk-talent-names").fill("Bulk Pack Talent");
        await dialog.locator(".effg-bulk-skill-select").selectOption("Gunnery");
        await dialog.getByRole("button", { name: "Apply" }).click();

        await expect(notification(page, "1 talent(s) updated successfully.")).toBeVisible();
        expect(await readModuleFlag(page, talent, FLAG)).toEqual(["Gunnery"]);
    } finally {
        await api.deletePack(page, pack);
    }
});

test("asks for a target, then for talent names, before changing anything", async ({ page, world }) => {
    const { ctx, talents } = await withTalents(world, ["untouched"]);

    const dialog = await openBulkUpdate(page, world);
    await dialog.locator(".effg-bulk-talent-names").fill(talents[0].itemName);
    await dialog.locator(".effg-bulk-skill-select").selectOption("Brawl");
    await dialog.getByRole("button", { name: "Apply" }).click();
    await expect(notification(page, "Please select a source.")).toBeVisible();

    await pickTarget(dialog, `Actor: ${ctx.actorName}`);
    await dialog.locator(".effg-bulk-talent-names").fill("");
    await dialog.getByRole("button", { name: "Apply" }).click();
    await expect(notification(page, "Please add at least one talent name.")).toBeVisible();

    expect(await readModuleFlag(page, talents[0].item, FLAG)).toBeNull();
});

test.describe("presets", () => {
    let presetLabel;

    test.beforeEach(async ({ world }) => {
        // A compendium of this test's own, so nothing a GM saved is read or overwritten
        presetLabel = fresh("qa-bulk-presets");
        await world.setModuleSetting(SETTING_PRESET_LABEL, presetLabel);
    });

    test.afterEach(async ({ page }) => {
        const pack = await page.evaluate(
            (label) => game.packs.find((p) => p.metadata.label === label)?.collection,
            presetLabel
        );
        if (pack) await api.deletePack(page, pack);
    });

    /** Save the dialog's targets under a name, through the preset dialog. */
    async function savePreset(page, dialog, name) {
        await dialog.locator(".effg-bulk-save-preset").click();
        const prompt = page.locator(".dialog").filter({ has: page.locator('input[name="preset-name"]') });
        await prompt.locator('input[name="preset-name"]').fill(name);
        await prompt.getByRole("button", { name: "Save Preset" }).click();
    }

    async function presetCount(page) {
        return page.evaluate(async (label) => {
            const pack = game.packs.find((p) => p.metadata.label === label);
            return pack ? (await pack.getDocuments()).length : 0;
        }, presetLabel);
    }

    test("a saved preset brings its targets back", async ({ page, world }) => {
        const { ctx } = await withTalents(world, []);
        const target = `Actor: ${ctx.actorName}`;

        let dialog = await openBulkUpdate(page, world);
        await pickTarget(dialog, target);
        await savePreset(page, dialog, "crew");
        await expect(notification(page, "Preset 'crew' saved successfully.")).toBeVisible();
        await closeSheet(dialog);

        dialog = await openBulkUpdate(page, world);
        await expect(dialog.locator(".effg-bulk-source-search")).toHaveValue("");
        await dialog.locator(".effg-bulk-target-preset-select").selectOption({ label: "crew" });
        await expect(dialog.locator(".effg-bulk-source-search")).toHaveValue(target);
    });

    test("saving over a preset asks first", async ({ page, world }) => {
        const { ctx } = await withTalents(world, []);

        const dialog = await openBulkUpdate(page, world);
        await pickTarget(dialog, `Actor: ${ctx.actorName}`);
        const saved = notification(page, "Preset 'crew' saved successfully.");
        await savePreset(page, dialog, "crew");
        await expect(saved).toBeVisible();
        // gone before saving again, so the notice after the overwrite is a new one
        await expect(saved).toHaveCount(0, { timeout: 30_000 });

        await savePreset(page, dialog, "crew");
        const confirm = page.locator(".dialog", { hasText: "Preset named 'crew' is already present. Overwrite?" });
        await confirm.getByRole("button", { name: "Yes" }).click();

        await expect(saved).toBeVisible();
        expect(await presetCount(page)).toBe(1);
    });
});
