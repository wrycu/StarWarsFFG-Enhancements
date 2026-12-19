import { test, expect, MODULE_ID } from "../support/fixtures";
import { useModuleTool } from "../support/pages/canvas";

/**
 * The opening crawl, driven the way a GM reaches it: through the module's scene controls.
 * Those only exist with a canvas, so this runs in the `canvas` project.
 */

/** Open the crawl picker from the module's scene control group. */
const openPicker = (page) => useModuleTool(page, "Opening crawl");

test.beforeEach(async ({ world, page }) => {
    await world.scene();
    // Start without the folder, so the "create it?" prompt is part of what is tested
    await page.evaluate(async (id) => {
        const folder = game.folders.getName(game.settings.get(id, "opening-crawl-folder"));
        if (folder) await folder.delete({ deleteSubfolders: true, deleteContents: true });
    }, MODULE_ID);
});

test("creates a crawl journal and launches it", async ({ page }) => {
    await openPicker(page);

    // No folder yet - accept the offer to make one
    await page.locator(".dialog .dialog-button.yes, .dialog button[data-action='yes']").first().click();

    const picker = page.locator("#ffg-star-wars-enhancements-opening-crawl-select");
    await expect(picker).toBeVisible();
    await picker.locator("button.create").click();

    // The new journal opens itself; the crawl is what it holds
    await expect.poll(() => page.evaluate(() => game.journal.getName("Episode X")?.id ?? null)).not.toBeNull();
    await page.evaluate(() => game.journal.getName("Episode X").sheet.close());

    await openPicker(page);
    await expect(picker.locator('select[name="journal_id"]')).toBeVisible();
    await picker.locator('button[type="submit"]:not(.create)').click();

    const crawl = page.locator("#ffg-star-wars-enhancements-opening-crawl");
    await expect(crawl).toBeVisible();
    // The journal's image is what the crawl pans to at the end
    await expect(crawl.locator(".backgroundSpace img")).toBeAttached();
});

test("refuses a journal with no episode heading", async ({ page }) => {
    await page.evaluate(async (id) => {
        const folder = await Folder.create({
            name: game.settings.get(id, "opening-crawl-folder"),
            type: "JournalEntry",
        });
        await JournalEntry.create({
            name: "No episode",
            folder: folder.id,
            pages: [{ name: "Crawl", type: "text", text: { content: "<h2>Title</h2><p>Body</p>" } }],
        });
    }, MODULE_ID);

    await openPicker(page);
    const picker = page.locator("#ffg-star-wars-enhancements-opening-crawl-select");
    await picker.locator('button[type="submit"]:not(.create)').click();

    // Not the permanent ones: Foundry pins a warning about the headless browser for the whole session
    await expect(page.locator("#notifications .notification.warning:not(.permanent)")).toBeVisible();
    await expect(page.locator("#ffg-star-wars-enhancements-opening-crawl")).toHaveCount(0);
});

/** Cut the whole intro to a second, and give the crawl a journal to play. */
async function shortCrawl(page, world) {
    const timings = ["text-delay", "text-duration", "crawl-delay", "crawl-duration", "crawl-duration-adjust"];
    for (const timing of [...timings, "pan-delay", "pan-duration"]) {
        await world.setModuleSetting(`opening-crawl-intro-${timing}`, 0);
    }
    await world.setModuleSetting("opening-crawl-intro-close-delay", 1);
    await page.evaluate(async (id) => {
        const folder = await Folder.create({
            name: game.settings.get(id, "opening-crawl-folder"),
            type: "JournalEntry",
        });
        const content = "<h1>Episode X</h1><h2>Title</h2><p>Body</p>";
        await JournalEntry.create({ name: "Short", folder: folder.id, pages: [{ name: "Crawl", text: { content } }] });
    }, MODULE_ID);
}

test("closes itself once the intro has played", async ({ page, world }) => {
    await shortCrawl(page, world);

    await openPicker(page);
    const picker = page.locator("#ffg-star-wars-enhancements-opening-crawl-select");
    await picker.locator('button[type="submit"]:not(.create)').click();

    const crawl = page.locator("#ffg-star-wars-enhancements-opening-crawl");
    await expect(crawl).toBeVisible();
    await expect(crawl).toHaveCount(0, { timeout: 15_000 });
});

test("the crawl fills the screen, and the launcher keeps its own size after it", async ({ page, world }) => {
    await shortCrawl(page, world);
    const screen = page.viewportSize();
    await openPicker(page);
    const picker = page.locator("#ffg-star-wars-enhancements-opening-crawl-select");
    await expect(picker.locator(".window-title")).toHaveText("Opening crawl");
    const before = await picker.boundingBox();
    await picker.locator('button[type="submit"]:not(.create)').click();

    const crawl = page.locator("#ffg-star-wars-enhancements-opening-crawl");
    await expect(crawl).toBeVisible();
    expect((await crawl.boundingBox()).width).toBe(screen.width);
    await expect(crawl).toHaveCount(0, { timeout: 15_000 });

    await openPicker(page);
    await expect(picker).toBeVisible();
    expect((await picker.boundingBox()).width).toBe(before.width);
    expect(before.width).toBeLessThan(screen.width / 2);
});
