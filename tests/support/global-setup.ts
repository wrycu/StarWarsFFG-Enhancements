import { chromium, expect, type FullConfig, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import systemGlobalSetup from "../system/support/global-setup";

const MODULE_ID = "ffg-star-wars-enhancements";

/**
 * Modules the world must have enabled: this one, and what module.json says it requires. Read from
 * the manifest rather than repeated here, so adding a dependency does not also mean editing this.
 */
const REQUIRED_MODULES: string[] = [
    MODULE_ID,
    ...JSON.parse(fs.readFileSync(path.resolve(__dirname, "../../module.json"), "utf8")).relationships.requires.map(
        (r: { id: string }) => r.id
    ),
];

/**
 * Module settings the suite depends on. Anything a test flips belongs here, so a run that never
 * reached teardown cannot change what the next one tests. The system's setup restores its own.
 */
const WORLD_DEFAULTS: [namespace: string, key: string, value: unknown][] = [
    // Without JB2A the module disables this itself - behind a dialog that sits over every test
    [MODULE_ID, "attack-animation-enable", false],
    [MODULE_ID, "dice-helper", true],
];

/** Wait for a (re)loaded page to be a booted world. */
export async function settled(page: Page): Promise<void> {
    await page.waitForFunction(() => (globalThis as any).game?.ready === true, undefined, { timeout: 60_000 });
    // the destiny tracker only exists once the system itself has booted
    await expect(page.locator("#destinyDark")).toBeVisible({ timeout: 30_000 });
}

/** A settings write that reloads the page destroys the context evaluating it - that is expected. */
const reloadIsFine = (err: unknown) => {
    if (!/context was destroyed|Execution context|navigation/i.test(String(err))) throw err;
};

async function enableModules(page: Page): Promise<void> {
    const missing = await page.evaluate((ids) => {
        const absent = ids.filter((id) => !game.modules.get(id));
        if (absent.length) throw new Error(`Not installed in this Foundry: ${absent.join(", ")}`);
        return ids.filter((id) => !game.modules.get(id).active);
    }, REQUIRED_MODULES);
    if (!missing.length) return;

    console.log(`[setup] enabling ${missing.join(", ")}`);
    await page
        .evaluate(async (ids) => {
            const config = { ...game.settings.get("core", "moduleConfiguration") };
            for (const id of ids) config[id] = true;
            await game.settings.set("core", "moduleConfiguration", config);
        }, missing)
        .catch(reloadIsFine);
    // Module activation only takes effect on load
    await page.goto("/game");
    await settled(page);

    const still = await page.evaluate((ids) => ids.filter((id) => !game.modules.get(id)?.active), REQUIRED_MODULES);
    if (still.length) throw new Error(`Could not enable ${still.join(", ")} in the world.`);
}

async function restoreDefaults(page: Page): Promise<void> {
    for (const [namespace, key, value] of WORLD_DEFAULTS) {
        const before = await page.evaluate(({ namespace, key }) => game.settings.get(namespace, key), {
            namespace,
            key,
        });
        if (before === value) continue;

        console.log(`[setup] ${namespace}.${key} is ${before}, restoring ${value}`);
        // One key per call, because a reload destroys the context this is evaluating in
        await page
            .evaluate(
                async ({ namespace, key, value }) => {
                    await game.settings.set(namespace, key, value);
                },
                { namespace, key, value }
            )
            .catch(reloadIsFine);
        await settled(page);

        const after = await page.evaluate(({ namespace, key }) => game.settings.get(namespace, key), {
            namespace,
            key,
        });
        if (after !== value) {
            throw new Error(`Could not restore "${namespace}.${key}": it is ${after}, expected ${value}.`);
        }
    }
}

/**
 * The system's setup first - it joins as Gamemaster, saves the login state, dismisses the system's
 * tour, restores the system's settings and seeds the OggDude dataset - then the module's part.
 */
async function globalSetup(config: FullConfig) {
    // Seeding takes a while and only the system's import-based fixtures need it. Opt in with SEED=1.
    if (!process.env.SEED) process.env.SKIP_SEED ??= "1";
    await systemGlobalSetup(config);

    const { baseURL, storageState, launchOptions } = config.projects[0].use;
    const browser = await chromium.launch({ args: launchOptions?.args });
    const context = await browser.newContext({ baseURL, storageState: storageState as string });
    const page = await context.newPage();
    await page.goto("/game");
    await settled(page);

    await enableModules(page);
    await restoreDefaults(page);

    // The module builds this journal on ready, without awaiting it. Tests that roll dice need it.
    await page.waitForFunction(
        (id) => game.journal.getName(game.settings.get(id, "dice-helper-data")) !== undefined,
        MODULE_ID,
        { timeout: 30_000 }
    );

    await browser.close();
}

export default globalSetup;
