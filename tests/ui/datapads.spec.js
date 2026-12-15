import { test, expect } from "../support/fixtures";

/**
 * The "new journal template" dialog, and the journals it makes.
 */

/** Open the dialog the scene control opens, without needing the canvas the control needs. */
async function openDialog(page) {
    await page.evaluate(async () => {
        const { create_datapad_journal } = await import("/modules/ffg-star-wars-enhancements/scripts/datapads.js");
        await create_datapad_journal();
    });
    const dialog = page.locator(".window-app.dialog").filter({ has: page.locator('select[name="template"]') });
    await expect(dialog).toBeVisible();
    return dialog;
}

for (const { option, needle } of [
    { option: "datapad", needle: '<div class="swdatapad">' },
    { option: "datapadlarge", needle: '<div class="swdatapadlarge">' },
    { option: "bounty", needle: '<div class="swdatapad-wanted">' },
]) {
    test(`creates a ${option} journal from its template`, async ({ page }) => {
        const dialog = await openDialog(page);
        await dialog.locator('select[name="template"]').selectOption(option);
        await dialog.locator("button.dialog-button.create").click();

        // The journal opens itself once created
        await expect(page.locator(".journal-entry, .journal-sheet").first()).toBeVisible();

        const content = await page.evaluate(
            (name) => game.journal.getName(name)?.pages.contents[0]?.text.content ?? null,
            option
        );
        expect(content, `a journal named "${option}" with one text page`).not.toBeNull();
        expect(content).toContain(needle);
    });
}

test("cancel makes nothing", async ({ page }) => {
    const before = await page.evaluate(() => game.journal.size);
    const dialog = await openDialog(page);
    await dialog.locator("button.dialog-button.cancel").click();
    await expect(dialog).toBeHidden();
    expect(await page.evaluate(() => game.journal.size)).toBe(before);
});
