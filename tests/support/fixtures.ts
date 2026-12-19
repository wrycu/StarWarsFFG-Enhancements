import type { Page } from "@playwright/test";
import { test as systemTest, expect } from "../system/support/fixtures";
import { World } from "../system/support/world";
import * as api from "../system/support/api";
import { recordNotifications } from "../system/support/console-guard";
import { MODULE_ID, REQUIRED_MODULES } from "./module";

/**
 * The system's test fixtures, with the module's additions on top.
 *
 * Import `test` and `expect` from here, not from `@playwright/test` or from tests/system: this is
 * what makes a spec fail on console errors and leave the world as it found it.
 */

/** World collections a test may add to through the UI, and which teardown sweeps. */
const COLLECTIONS = ["actors", "items", "journal", "folders", "messages", "scenes", "macros", "tables"] as const;

type Snapshot = Record<(typeof COLLECTIONS)[number], string[]>;

/**
 * Console noise from the module that is not worth failing a test over.
 */
const MODULE_ALLOWED: RegExp[] = [
    // The dice helper probes for a translated journal first and falls back to English
    /dice_helper_[a-z]+\.json/,
    // Audio the module plays, refused by a headless browser that has had no user gesture
    /play\(\) failed|NotAllowedError/,
];

/**
 * The windows open on the page, keyed by kind: ApplicationV1 by app id, ApplicationV2 by id.
 * Framed V2 windows only - ApplicationV2 also tracks the sidebar, hotbar and friends.
 * Runs in the browser.
 */
function openWindows(): string[] {
    const v1 = Object.keys(ui.windows).map((id) => `v1:${id}`);
    const v2Apps = [...(foundry.applications.instances?.values?.() ?? [])];
    const v2 = v2Apps.filter((a: any) => a.hasFrame).map((a: any) => `v2:${a.id}`);
    return [...v1, ...v2];
}

/** Unique per scene, so a failed test can't collide with the next one. */
let seq = 0;

/**
 * The system's World, plus what the module's tests need.
 *
 * The system's World removes what it built. The module's features also create documents of their
 * own - journals from a dialog, chat messages from a roll - which nothing tracked, so those are
 * swept up by comparing against a snapshot taken before the test.
 */
export class ModuleWorld extends World {
    private before: Snapshot | null = null;
    /** Windows already open before the test, which teardown leaves alone - the destiny tracker, say. */
    private windowsBefore: string[] = [];
    /** Modules a test turned on or off, and whether each was on before. */
    private modules: [id: string, active: boolean][] = [];
    /** Module settings written without waiting, and what each was before. */
    private quietSettings: [key: string, value: unknown][] = [];

    constructor(page: Page) {
        super(page);
    }

    /** Fail fast if the module or a module it requires is not running. */
    async assertModuleReady(): Promise<void> {
        const inactive = await this.page.evaluate(
            (ids) => ids.filter((id) => !game.modules.get(id)?.active),
            REQUIRED_MODULES
        );
        if (inactive.length) {
            throw new Error(
                `Not active in this world: ${inactive.join(", ")}.\n` +
                    "Global setup enables them - did it run against this server?"
            );
        }
    }

    /** Record what the world holds and what is open, so teardown can tell what the test added. */
    async snapshot(): Promise<void> {
        this.before = (await this.page.evaluate((names) => {
            const out: Record<string, string[]> = {};
            for (const name of names) out[name] = game[name].map((d: any) => d.id);
            return out;
        }, COLLECTIONS as unknown as string[])) as Snapshot;
        this.windowsBefore = await this.page.evaluate(openWindows);
    }

    /** A small scene, activated and drawn, for specs in the canvas project. */
    async scene(name = "qa-scene"): Promise<string> {
        return this.track(
            await api.createScene(this.page, `${name}-${process.pid.toString(36)}-${(seq++).toString(36)}`)
        );
    }

    /**
     * Change one of the module's settings for the length of the test. Teardown puts it back.
     *
     * The system's `setSetting` waits two seconds after each write, and again on restoring it, in
     * case the write reloaded the page. Only a setting with an `onChange` or `requiresReload` can,
     * so the rest are written and put back without the wait.
     */
    async setModuleSetting(key: string, value: unknown): Promise<void> {
        if (await this.mayReload(key)) return this.setSetting(key, value, MODULE_ID);
        const before = await api.setSetting(this.page, key, value, MODULE_ID);
        this.quietSettings.push([key, before]);
    }

    private async mayReload(key: string): Promise<boolean> {
        return this.page.evaluate((id) => {
            const config = game.settings.settings.get(id);
            return !config || Boolean(config.onChange || config.requiresReload);
        }, `${MODULE_ID}.${key}`);
    }

    /**
     * The id of a user who is not a GM, made for the test when the world has none - a world fresh
     * from CI has only the Gamemaster. Teardown removes one it made.
     */
    async player(): Promise<string> {
        const existing = await this.page.evaluate(() => game.users.find((u: any) => !u.isGM)?.id ?? null);
        if (existing) return existing;
        const uuid = await this.page.evaluate(async () => {
            const user = await game.users.documentClass.create({ name: "qa-player", role: CONST.USER_ROLES.PLAYER });
            return user.uuid;
        });
        this.track(uuid);
        return uuid.split(".").pop() as string;
    }

    /** Is another module installed in this Foundry - enabled or not? */
    async hasModule(id: string): Promise<boolean> {
        return this.page.evaluate((id) => game.modules.has(id), id);
    }

    /**
     * Turn another module on or off for the length of the test. Teardown puts it back. Either way
     * costs a page reload, as Foundry only loads modules when the page does.
     */
    async setModuleActive(id: string, active: boolean): Promise<void> {
        const before = await this.page.evaluate((id) => game.modules.get(id)?.active ?? null, id);
        if (before === null) throw new Error(`${id} is not installed in this Foundry`);
        if (before === active) return;
        await this.applyModuleActive(id, active);
        this.modules.push([id, before]);
    }

    private async applyModuleActive(id: string, active: boolean): Promise<void> {
        await this.page.evaluate(
            async ({ id, active }) => {
                const config = { ...game.settings.get("core", "moduleConfiguration"), [id]: active };
                await game.settings.set("core", "moduleConfiguration", config);
            },
            { id, active }
        );
        await this.page.reload();
        await this.page.waitForFunction(() => (globalThis as any).game?.ready === true, undefined, {
            timeout: 60_000,
        });
        await this.assertReady();
        // the new page has its own `ui.notifications`, which the guard knows nothing about
        await recordNotifications(this.page);
    }

    /**
     * The system's teardown, then anything the test created that it did not track. The windows the
     * test opened are closed first: a sheet left open on a deleted document throws when it next
     * renders.
     */
    async teardown(): Promise<void> {
        const opened = (await this.page.evaluate(openWindows)).filter((id) => !this.windowsBefore.includes(id));
        await this.page.evaluate(async (ids) => {
            const app = (id: string) =>
                id.startsWith("v1:") ? ui.windows[id.slice(3)] : foundry.applications.instances?.get(id.slice(3));
            // v1 windows close the normal, animated way: without the animation v1 unregisters the app
            // but leaves its element in the page, and the next app with that id adopts it - header
            // buttons still wired to the old, closed app.
            const close = (id: string) =>
                id.startsWith("v1:") ? app(id)?.close() : app(id)?.close({ animate: false });
            await Promise.allSettled(ids.map(close));

            // A window already closing ignores close() and finishes its animation in its own time -
            // long enough to still be on screen when the next test starts.
            const deadline = Date.now() + 5_000;
            while (ids.some((id) => app(id)) && Date.now() < deadline) {
                await new Promise((r) => setTimeout(r, 25));
            }
        }, opened);

        try {
            for (const [key, value] of this.quietSettings.reverse()) {
                await api.setSetting(this.page, key, value, MODULE_ID);
            }
            this.quietSettings = [];
            await super.teardown();
        } finally {
            // last, as each costs a reload - and even if the cleanup above failed, so a module the
            // test turned on is not left on for every test after it
            for (const [id, active] of this.modules.reverse()) await this.applyModuleActive(id, active);
            this.modules = [];
        }

        if (!this.before) return;
        await this.page.evaluate(async (before) => {
            for (const [name, ids] of Object.entries(before)) {
                const keep = new Set(ids);
                const created = game[name].filter((d: any) => !keep.has(d.id)).map((d: any) => d.id);
                if (created.length) await game[name].documentClass.deleteDocuments(created);
            }
        }, this.before);
        this.before = null;
    }
}

export const test = systemTest.extend<{ world: ModuleWorld; worldForEveryTest: void }>({
    /** The system's guard, told about the module's own noise. */
    consoleGuard: async ({ consoleGuard }, use) => {
        for (const pattern of MODULE_ALLOWED) consoleGuard.allow(pattern);
        await use(consoleGuard);
    },

    /** The module's World in place of the system's. */
    world: async ({ page, consoleGuard }, use) => {
        void consoleGuard; // must be listening before the test touches anything
        const world = new ModuleWorld(page);
        await world.assertReady();
        await world.assertModuleReady();
        await world.snapshot();
        await use(world);
        await world.teardown();
    },

    /**
     * Sets up `world` for every test, asked for or not. The module's specs mostly drive the UI
     * through `page`, and should be cleaned up after - and held to the console guard - all the
     * same. A fixture of its own because Playwright will not make an inherited one automatic.
     */
    worldForEveryTest: [
        async ({ world }, use) => {
            void world;
            await use();
        },
        { auto: true },
    ],
});

export { expect, MODULE_ID };

/** The system's helpers for driving Foundry, so specs need only the one import. */
export * as api from "../system/support/api";
