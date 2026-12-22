import { test, expect } from "../support/fixtures";
import { confirmDialog } from "../system/support/api";
import { idOf, readModuleFlag, setModuleFlag } from "../support/flags";
import {
    closeSheet,
    editItem,
    enterValue,
    itemRow,
    openActorSheet,
    rollItem,
    showSheetTab,
    showSidebarTab,
} from "../support/pages/sheets";

/**
 * Special ammo: gear marked as ammo, picked on a weapon, spent by rolling that weapon.
 *
 * Everything under test goes through the sheets and the roll dialog, as a player does it. The API
 * only arranges state (the character, its items, a feature's switches) and reads the result back.
 */

const SETTING_ENABLE = "special-ammo-enable";
const SETTING_AUTO_DEPLETE = "special-ammo-auto-deplete";
const FLAG_WEAPON = "special-ammo";
const FLAG_GEAR = "ammo-data";

/** A character with an equipped weapon, and gear items. */
async function arm(world, gear = [{}]) {
    const ctx = await world.build({ actor: "character", item: "weapon", label: "ammo" });
    const items = [];
    for (const { quantity = 1, label = "cell" } of gear) {
        items.push(await world.addItem(ctx, { item: "gear", label, itemOverrides: { quantity: { value: quantity } } }));
    }
    return { ctx, gear: items };
}

/** A gear item that is ammo - already picked by the weapon. */
async function load(page, weapon, gear, { max = 10, current = max } = {}) {
    await setModuleFlag(page, gear.item, FLAG_GEAR, { canBeUsedAsAmmo: true, ammoMax: max, ammoCurrent: current });
    await setModuleFlag(page, weapon.item, FLAG_WEAPON, {
        hasSpecialAmmo: true,
        ammoFilter: gear.itemName,
        selectedAmmo: idOf(gear.item),
    });
}

async function readQuantity(page, uuid) {
    return page.evaluate(async (uuid) => (await fromUuid(uuid)).system.quantity.value, uuid);
}

/** The newest ammo card. Not the newest message: the dice helper can post its own after the roll. */
function lastAmmoCard(page) {
    return page.locator("#chat .chat-message .special-ammo-chat").last();
}

test.describe("with special ammo switched off", () => {
    test("the sheets show no ammo fields", async ({ page, world }) => {
        const { ctx, gear } = await arm(world);
        const sheet = await openActorSheet(page, ctx.actor);

        const weaponSheet = await editItem(page, sheet, ctx.item);
        await showSheetTab(weaponSheet, "configuration");
        await expect(weaponSheet.locator('.tab[data-tab="configuration"]')).toBeVisible();
        await expect(weaponSheet.locator(".special-ammo-settings")).toHaveCount(0);
        await closeSheet(weaponSheet);

        const gearSheet = await editItem(page, sheet, gear[0].item);
        await expect(gearSheet.locator(".sheet-body")).toBeVisible();
        await expect(gearSheet.locator(".gear-ammo-settings")).toHaveCount(0);
    });
});

test.describe("with special ammo switched on", () => {
    test.beforeEach(async ({ world }) => {
        await world.setModuleSetting(SETTING_ENABLE, true);
    });

    test("a gear item can be made into ammo on its sheet", async ({ page, world }) => {
        const { ctx, gear } = await arm(world);
        const sheet = await openActorSheet(page, ctx.actor);
        const gearSheet = await editItem(page, sheet, gear[0].item);
        const settings = gearSheet.locator(".gear-ammo-settings");

        await expect(settings.locator('input[name="flags.ammo-data.ammoMax"]')).toHaveCount(0);
        await settings.locator('input[name="flags.ammo-data.canBeUsedAsAmmo"]').check();

        const ammoData = () => readModuleFlag(page, gear[0].item, FLAG_GEAR);
        await enterValue(settings.locator('input[name="flags.ammo-data.ammoMax"]'), 12);
        await expect.poll(ammoData).toMatchObject({ ammoMax: 12 });
        await enterValue(settings.locator('input[name="flags.ammo-data.ammoCurrent"]'), 7);

        await expect.poll(ammoData).toEqual({ canBeUsedAsAmmo: true, ammoMax: 12, ammoCurrent: 7 });
    });

    test("a weapon offers only the ammo its filter names", async ({ page, world }) => {
        const { ctx, gear } = await arm(world, [{ label: "cell" }, { label: "unnamed" }, { label: "not-ammo" }]);
        const [named, unnamed, notAmmo] = gear;
        for (const g of [named, unnamed]) {
            await setModuleFlag(page, g.item, FLAG_GEAR, { canBeUsedAsAmmo: true, ammoMax: 10, ammoCurrent: 10 });
        }

        const sheet = await openActorSheet(page, ctx.actor);
        const weaponSheet = await editItem(page, sheet, ctx.item);
        await showSheetTab(weaponSheet, "configuration");
        const settings = weaponSheet.locator(".special-ammo-settings");

        await expect(settings.locator("select")).toHaveCount(0);
        await settings.locator('input[name="flags.special-ammo.hasSpecialAmmo"]').check();
        // Named in the filter but not ammo, and ammo but not named: neither may be offered
        await enterValue(
            settings.locator('input[name="flags.special-ammo.ammoFilter"]'),
            `${named.itemName}, ${notAmmo.itemName}`
        );

        const select = settings.locator('select[name="flags.special-ammo.selectedAmmo"]');
        await expect(select.locator("option")).toHaveText(["-- None --", named.itemName]);
        await select.selectOption({ label: named.itemName });

        const weaponAmmo = () => readModuleFlag(page, ctx.item, FLAG_WEAPON);
        await expect.poll(weaponAmmo).toMatchObject({ hasSpecialAmmo: true, selectedAmmo: idOf(named.item) });
    });

    test("rolling the weapon spends one ammo and says so in chat", async ({ page, world }) => {
        const { ctx, gear } = await arm(world);
        await load(page, ctx, gear[0], { max: 10 });

        const sheet = await openActorSheet(page, ctx.actor);
        await rollItem(page, sheet, ctx.item);

        await expect(lastAmmoCard(page)).toContainText(`${gear[0].itemName} (9/10)`);
        await expect.poll(() => readModuleFlag(page, gear[0].item, FLAG_GEAR)).toMatchObject({ ammoCurrent: 9 });
    });

    test("an ammo is spent once, however often the card is drawn", async ({ page, world }) => {
        const { ctx, gear } = await arm(world);
        await load(page, ctx, gear[0], { max: 10 });

        const sheet = await openActorSheet(page, ctx.actor);
        await rollItem(page, sheet, ctx.item);
        await expect.poll(() => readModuleFlag(page, gear[0].item, FLAG_GEAR)).toMatchObject({ ammoCurrent: 9 });

        // A reload draws the chat log again, card included
        await world.reload();
        await expect(lastAmmoCard(page)).toBeAttached();
        // the module writes without waiting, so give a second write the chance to land
        await page.waitForTimeout(1_000);
        expect(await readModuleFlag(page, gear[0].item, FLAG_GEAR)).toMatchObject({ ammoCurrent: 9 });
    });

    test("an empty weapon says it is out of ammo", async ({ page, world }) => {
        const { ctx, gear } = await arm(world);
        await load(page, ctx, gear[0], { max: 10, current: 0 });

        const sheet = await openActorSheet(page, ctx.actor);
        await rollItem(page, sheet, ctx.item);

        await expect(lastAmmoCard(page)).toContainText("out of ammo!");
        expect(await readModuleFlag(page, gear[0].item, FLAG_GEAR)).toMatchObject({ ammoCurrent: 0 });
    });

    test("without auto-deplete an emptied magazine is kept", async ({ page, world }) => {
        const { ctx, gear } = await arm(world, [{ quantity: 2 }]);
        await load(page, ctx, gear[0], { max: 10, current: 1 });

        const sheet = await openActorSheet(page, ctx.actor);
        await rollItem(page, sheet, ctx.item);

        await expect.poll(() => readModuleFlag(page, gear[0].item, FLAG_GEAR)).toMatchObject({ ammoCurrent: 0 });
        expect(await readQuantity(page, gear[0].item)).toBe(2);
    });

    test.describe("with auto-deplete", () => {
        test.beforeEach(async ({ world }) => {
            await world.setModuleSetting(SETTING_AUTO_DEPLETE, true);
        });

        test("an emptied magazine is swapped for a full one", async ({ page, world }) => {
            const { ctx, gear } = await arm(world, [{ quantity: 2 }]);
            await load(page, ctx, gear[0], { max: 10, current: 1 });

            const sheet = await openActorSheet(page, ctx.actor);
            await rollItem(page, sheet, ctx.item);

            await expect.poll(() => readQuantity(page, gear[0].item)).toBe(1);
            await expect.poll(() => readModuleFlag(page, gear[0].item, FLAG_GEAR)).toMatchObject({ ammoCurrent: 10 });
        });

        test("the last magazine is used up and the weapon's pick cleared", async ({ page, world }) => {
            const { ctx, gear } = await arm(world, [{ quantity: 1 }]);
            await load(page, ctx, gear[0], { max: 10, current: 1 });

            const sheet = await openActorSheet(page, ctx.actor);
            await rollItem(page, sheet, ctx.item);

            await expect.poll(() => readQuantity(page, gear[0].item)).toBe(0);
            // As the setting's hint promises
            await expect.poll(() => readModuleFlag(page, ctx.item, FLAG_WEAPON)).toMatchObject({ selectedAmmo: "" });
        });
    });

    test("a quality dropped on the ammo shows on its card", async ({ page, world }) => {
        const { ctx, gear } = await arm(world);
        await load(page, ctx, gear[0], { max: 10 });
        const pierce = await world.item({ item: "itemmodifier", label: "pierce", itemOverrides: { rank: 2 } });
        const pierceName = await page.evaluate(async (uuid) => (await fromUuid(uuid)).name, pierce);

        const sheet = await openActorSheet(page, ctx.actor);
        const gearSheet = await editItem(page, sheet, gear[0].item);
        await showSheetTab(gearSheet, "attributes");

        await showSidebarTab(page, "items");
        const entry = page.locator(`#items .directory-item[data-entry-id="${idOf(pierce)}"]`);
        await entry.dragTo(gearSheet.locator(".gear-ammo-qualities"));
        await expect(gearSheet.locator(".gear-ammo-qualities .item-name")).toHaveText([pierceName]);
        await closeSheet(gearSheet);

        await rollItem(page, sheet, ctx.item);
        await expect(lastAmmoCard(page).locator(".special-ammo-quality-pill")).toHaveText([`${pierceName} 2`]);
    });

    test("deleting the picked ammo clears the weapon's pick", async ({ page, world }) => {
        const { ctx, gear } = await arm(world);
        await load(page, ctx, gear[0], { max: 10 });

        const sheet = await openActorSheet(page, ctx.actor);
        await itemRow(sheet, gear[0].item).locator(".item-delete").click();
        // The system asks before deleting an owned item
        expect(await confirmDialog(page)).toBe(true);
        await expect(itemRow(sheet, gear[0].item)).toHaveCount(0);

        const weaponSheet = await editItem(page, sheet, ctx.item);
        await showSheetTab(weaponSheet, "configuration");
        // Opening the sheet is what notices the ammo is gone, and it must still draw the section once
        await expect(weaponSheet.locator(".special-ammo-settings")).toHaveCount(1);
        await expect(weaponSheet.locator('select[name="flags.special-ammo.selectedAmmo"]')).toHaveValue("");
        await expect.poll(() => readModuleFlag(page, ctx.item, FLAG_WEAPON)).toMatchObject({ selectedAmmo: "" });
    });
});
