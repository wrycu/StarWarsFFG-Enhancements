import { expect, type Locator, type Page } from "@playwright/test";
import { countChatMessages, type Uuid } from "../../system/support/api";
import { idOf } from "../flags";

/**
 * Getting around Foundry the way a player does: the sidebar, actor and item sheets, the roll dialog.
 */

/** Bring a sidebar tab up. Its button toggles: clicked while showing, it collapses the sidebar. */
export async function showSidebarTab(page: Page, tab: string): Promise<void> {
    const showing = await page.evaluate((tab) => ui.sidebar.expanded && ui.sidebar.tabGroups.primary === tab, tab);
    if (!showing) await page.locator(`#sidebar-tabs [data-tab="${tab}"]`).click();
}

/** Switch a sheet to one of its tabs. */
export async function showSheetTab(sheet: Locator, tab: string): Promise<void> {
    await sheet.locator(`nav.sheet-tabs [data-tab="${tab}"]`).click();
}

/**
 * Open an actor from the Actors directory, on one of its sheet's tabs. Defaults to Gear &
 * Equipment, where the weapons and gear are.
 */
export async function openActorSheet(page: Page, actor: Uuid, tab = "items"): Promise<Locator> {
    await showSidebarTab(page, "actors");
    await page.locator(`#actors .directory-item[data-entry-id="${idOf(actor)}"] .entry-name`).click();
    const sheet = page.locator(`[id$="-Actor-${idOf(actor)}"]`);
    await showSheetTab(sheet, tab);
    return sheet;
}

/** An owned item's row on the open actor sheet. Only the visible one: a tab can list it twice. */
export function itemRow(sheet: Locator, item: Uuid): Locator {
    const rows = sheet.locator(`li.item[data-item-id="${idOf(item)}"]`);
    return rows.filter({ visible: true }).first();
}

/** Open an owned item's sheet from its row on the actor sheet. */
export async function editItem(page: Page, sheet: Locator, item: Uuid): Promise<Locator> {
    await itemRow(sheet, item).locator(".item-edit").click();
    return page.locator(`[id$="-Item-${idOf(item)}"]`);
}

/** Close a sheet from its header, so it stops covering the one underneath. */
export async function closeSheet(sheet: Locator): Promise<void> {
    // v1 wires a window's header buttons half a second after it opens, and a click before that is
    // lost - so click until it goes, but only while it is there: once closing, it slides away.
    // The click's own time is for getting it made, which a slow runner can take seconds over.
    await expect(async () => {
        if (await sheet.count()) await sheet.locator(".window-header .close").click({ timeout: 5_000 });
        await expect(sheet).toHaveCount(0, { timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
}

/** Roll an item from its row on the actor sheet, and accept the dice pool as the dialog built it. */
export async function rollItem(page: Page, sheet: Locator, item: Uuid): Promise<void> {
    const before = await countChatMessages(page);
    await itemRow(sheet, item).locator(".item-rollable").click();
    await page.locator("#roll-builder button", { hasText: "Roll" }).click();
    await expect.poll(() => countChatMessages(page)).toBeGreaterThan(before);
}

/** Roll a skill from its row on the actor sheet's Characteristics tab, and accept the dice pool. */
export async function rollSkill(page: Page, sheet: Locator, skill: string): Promise<void> {
    const before = await countChatMessages(page);
    await showSheetTab(sheet, "characteristics");
    await sheet.locator(`.skill[data-ability="${skill}"] .roll-button`).click();
    await page.locator("#roll-builder button", { hasText: "Roll" }).click();
    await expect.poll(() => countChatMessages(page)).toBeGreaterThan(before);
}

/**
 * Click away Foundry's permanent warnings. With a canvas, the one about hardware acceleration sits
 * across the top of the screen, over the tabs of any sheet that opens there.
 */
export async function dismissPermanentNotifications(page: Page): Promise<void> {
    const permanent = page.locator("#notifications .notification.permanent");
    for (const notification of await permanent.all()) await notification.click();
    await expect(permanent).toHaveCount(0);
}

/** Type into a field and leave it, for listeners that act on `change` rather than on input. */
export async function enterValue(input: Locator, value: string | number): Promise<void> {
    await input.fill(String(value));
    await input.blur();
}
