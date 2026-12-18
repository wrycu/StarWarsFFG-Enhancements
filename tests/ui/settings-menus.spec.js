import { test, expect } from "../support/fixtures";
import { dismissPermanentNotifications, showSidebarTab } from "../support/pages/sheets";
import { MODULE_ID } from "../support/module";

/**
 * The module's settings menus: one for each of attack animations, the opening crawl, title cards
 * and the talent checker, each opened from its button under Configure Settings.
 */

const ATTACK = "Attack Animation settings";
const CRAWL = "Opening Crawl settings";
const TITLE_CARDS = "Title Cards settings";
const TALENT = "Talent Checker settings";

/** Each menu, the settings it shows - by the start of their keys - and any it leaves to another dialog. */
const MENUS = [
    { title: ATTACK, prefixes: ["attack-animation-"], elsewhere: ["attack-animation-custom-entries"] },
    { title: CRAWL, prefixes: ["opening-crawl-"], elsewhere: [] },
    { title: TITLE_CARDS, prefixes: ["title-cards-"], elsewhere: [] },
    { title: TALENT, prefixes: ["talent-checker-", "minionsize-sync-", "stimpack-sync-"], elsewhere: [] },
];

/** Open Configure Settings at the module's page, then one of its menus. Returns the menu's window. */
async function openMenu(page, title) {
    await showSidebarTab(page, "settings");
    await page.getByRole("button", { name: "Configure Settings" }).click();
    const config = page.locator("#settings-config");
    await config.locator(`nav [data-tab="${MODULE_ID}"]`).click();
    const row = config.locator(".form-group").filter({ hasText: title });
    await row.getByRole("button").click();
    const menu = page.locator(".window-app").filter({ has: page.locator(".window-title", { hasText: title }) });
    await expect(menu).toBeVisible();
    return menu;
}

/** One setting's field in a menu. */
const field = (menu, key) => menu.locator(`[name="${MODULE_ID}.${key}"]`);

/** Save the menu, which closes it once the settings are written. */
async function save(menu) {
    await menu.getByRole("button", { name: "Save" }).click();
    await expect(menu).toHaveCount(0);
}

const setting = (page, key) => page.evaluate(([module, key]) => game.settings.get(module, key), [MODULE_ID, key]);

/** What a menu's fields show: ticked or not for a checkbox, the text of anything else. */
const shown = (menu) =>
    menu.locator("input[name], select[name]").evaluateAll((fields) => {
        const value = (field) => (field.type === "checkbox" ? field.checked : field.value);
        return Object.fromEntries(fields.map((field) => [field.name, value(field)]));
    });

/** The settings a menu should show, as its fields would show them. */
const expected = (page, menu) =>
    page.evaluate(
        ({ module, prefixes, elsewhere }) => {
            const ours = (s) => prefixes.some((prefix) => s.key.startsWith(prefix)) && !elsewhere.includes(s.key);
            const settings = [...game.settings.settings.values()].filter((s) => s.namespace === module && ours(s));
            const value = (s) => {
                const current = game.settings.get(module, s.key);
                return s.type === Boolean ? current : String(current);
            };
            return Object.fromEntries(settings.map((s) => [`${module}.${s.key}`, value(s)]));
        },
        { module: MODULE_ID, prefixes: menu.prefixes, elsewhere: menu.elsewhere }
    );

test.beforeEach(async ({ page }) => {
    await dismissPermanentNotifications(page);
});

/**
 * Close any menu left open, as a user would, and any file browser opened from one. Left to teardown, which closes it and Configure
 * Settings together, Foundry refreshes Configure Settings as it is taken down, and throws.
 */
test.afterEach(async ({ page }) => {
    // a file browser opened from a menu sits on top of it
    const browser = page.locator("#file-picker");
    if (await browser.count()) await browser.locator('header [data-action="close"]').click();
    await expect(browser).toHaveCount(0);
    // the last opened is on top
    const menus = page.locator(".window-app").filter({ has: page.locator(".window-title", { hasText: "settings" }) });
    for (const menu of (await menus.all()).reverse()) await close(menu);
});

/** Close a window from its header. Foundry ignores the header's buttons for half a second after it opens. */
async function close(window) {
    await expect(async () => {
        await window.locator(".header-button.close").click();
        await expect(window).toHaveCount(0, { timeout: 1_000 });
    }).toPass();
}

for (const menu of MENUS) {
    test(`${menu.title} lists the feature's settings, at their current values`, async ({ page }) => {
        const window = await openMenu(page, menu.title);

        expect(await shown(window)).toEqual(await expected(page, menu));
    });
}

test("saving the attack animation settings keeps the by-name entries", async ({ page, world }) => {
    const grenade = { name: "grenade", animation: "grenade.webm", animation_count: "1-1", sound: "boom.wav" };
    const entries = [{ ...grenade, focus_target: true }];
    await world.setModuleSetting("attack-animation-custom-entries", entries);
    await world.setModuleSetting("attack-animation-brawl-sound", "punch.wav");
    const menu = await openMenu(page, ATTACK);
    await field(menu, "attack-animation-brawl-sound").fill("kick.wav");
    await save(menu);

    expect(await setting(page, "attack-animation-brawl-sound")).toBe("kick.wav");
    expect(await setting(page, "attack-animation-custom-entries")).toEqual(entries);
});

test("numbers are saved as numbers, the slider's included", async ({ page, world }) => {
    await world.setModuleSetting("opening-crawl-music-delay", 0);
    await world.setModuleSetting("opening-crawl-intro-crawl-speed", 1);
    const menu = await openMenu(page, CRAWL);
    await field(menu, "opening-crawl-music-delay").fill("7");
    await field(menu, "opening-crawl-intro-crawl-speed").fill("2.5");
    await expect(menu.locator(".range-value")).toHaveText("2.5");
    await save(menu);

    expect(await setting(page, "opening-crawl-music-delay")).toBe(7);
    expect(await setting(page, "opening-crawl-intro-crawl-speed")).toBe(2.5);
});

test("a feature can be turned on", async ({ page, world }) => {
    await world.setModuleSetting("stimpack-sync-enable", false);
    const menu = await openMenu(page, TALENT);
    await field(menu, "stimpack-sync-enable").check();
    await save(menu);

    expect(await setting(page, "stimpack-sync-enable")).toBe(true);
});

test("Reset shows the defaults, and changes nothing until saved", async ({ page, world }) => {
    await world.setModuleSetting("opening-crawl-music-delay", 7);
    await world.setModuleSetting("opening-crawl-intro-crawl-speed", 2.5);
    const menu = await openMenu(page, CRAWL);
    await menu.getByRole("button", { name: "Reset" }).click();

    await expect(field(menu, "opening-crawl-music-delay")).toHaveValue("0");
    await expect(field(menu, "opening-crawl-intro-crawl-speed")).toHaveValue("1");
    await expect(menu.locator(".range-value")).toHaveText("1");
    // saving would write every one of the crawl's settings back to its default, so it isn't done here
    expect(await setting(page, "opening-crawl-music-delay")).toBe(7);
    expect(await setting(page, "opening-crawl-intro-crawl-speed")).toBe(2.5);
});

/** A setting of each kind of file, and the browser its Browse button should open. */
const FILES = [
    { menu: CRAWL, key: "opening-crawl-music", browser: "Audio Browser" },
    { menu: CRAWL, key: "opening-crawl-logo", browser: "Image Browser" },
    { menu: TITLE_CARDS, key: "title-cards-logo", browser: "Image Browser" },
    { menu: ATTACK, key: "attack-animation-brawl-animation", browser: "Video Browser" },
    { menu: TALENT, key: "talent-checker-status", browser: "Image Browser" },
];

for (const file of FILES) {
    test(`${file.key}'s Browse button opens the ${file.browser}`, async ({ page }) => {
        const menu = await openMenu(page, file.menu);
        await menu.locator(`button.file-picker[data-target="${MODULE_ID}.${file.key}"]`).click();

        await expect(page.locator("#file-picker .window-title")).toHaveText(file.browser);
    });
}

test("two menus open side by side, each in a window of its own", async ({ page }) => {
    const crawl = await openMenu(page, CRAWL);
    // the first menu leaves Configure Settings within reach, to open the second from
    const cards = await openMenu(page, TITLE_CARDS);

    await expect(crawl).toBeVisible();
    await expect(field(crawl, "opening-crawl-music")).toHaveCount(1);
    await expect(field(cards, "title-cards-music")).toHaveCount(1);
    const crawlId = await crawl.getAttribute("id");
    expect(await cards.getAttribute("id")).not.toBe(crawlId);
});
