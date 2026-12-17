import { expect, type Locator, type Page } from "@playwright/test";
import type { Uuid } from "../../system/support/api";
import { idOf } from "../flags";
import { MODULE_ID } from "../module";
import { showSidebarTab } from "./sheets";

/**
 * Dragging actors onto it and opening its tokens.
 */

type Point = { x: number; y: number };

/** Pan the view to `view`, then say where a point on the scene is on the page. */
async function onScreen(page: Page, point: Point, view: Point & { scale?: number } = point): Promise<Point> {
    return page.evaluate(
        async ({ point, view }) => {
            await canvas.animatePan({ ...view, duration: 0 });
            // the stage turns world coordinates into the canvas's own, and the canvas sits on the page
            const local = canvas.stage.toGlobal(point);
            const rect = canvas.app.view.getBoundingClientRect();
            return { x: rect.left + local.x, y: rect.top + local.y };
        },
        { point, view }
    );
}

/** How many actors have been dropped, so each lands somewhere new. */
let drops = 0;

/**
 * Drag an actor from the Actors directory onto the scene. Returns the id of the token it makes.
 * Each drop lands somewhere new, so tokens never stack and a click reaches the one it means.
 */
export async function dropActor(page: Page, actor: Uuid): Promise<string> {
    await showSidebarTab(page, "actors");
    const before = await page.evaluate(() => canvas.tokens.placeables.map((t: any) => t.id));

    // A drop outside the scene's own area is ignored, so aim inside it, at one of a 4x4 grid of
    // cells, with the view pulled back far enough to show the whole scene.
    const scene = await page.evaluate(() => {
        const { x, y, width, height } = canvas.dimensions.sceneRect;
        return { x, y, width, height };
    });
    const cell = drops++ % 16;
    const point = { x: scene.x + 150 + (cell % 4) * 200, y: scene.y + 150 + Math.floor(cell / 4) * 200 };
    const middle = { x: scene.x + scene.width / 2, y: scene.y + scene.height / 2, scale: 0.5 };
    const target = await onScreen(page, point, middle);

    const entry = page.locator(`#actors .directory-item[data-entry-id="${idOf(actor)}"]`);
    await entry.dragTo(page.locator("#board"), { targetPosition: target });

    const dropped = () =>
        page.evaluate(
            ({ before, actorId }) => {
                const isNew = (t: any) => t.document.actorId === actorId && !before.includes(t.id);
                return canvas.tokens.placeables.find(isNew)?.id ?? null;
            },
            { before, actorId: idOf(actor) }
        );
    await expect.poll(dropped).not.toBeNull();
    return (await dropped())!;
}

/** Open a token's sheet by double-clicking it on the scene. */
export async function openTokenSheet(page: Page, tokenId: string, actor: Uuid): Promise<Locator> {
    const centre = await page.evaluate((tokenId) => canvas.tokens.get(tokenId)?.center ?? null, tokenId);
    if (!centre) throw new Error(`No token ${tokenId} on the canvas`);

    // An unlinked token's sheet is its own actor's, whose id still ends in the actor it came from
    const sheet = page.locator(`[id$="-Actor-${idOf(actor)}"]`);
    // A token that is redrawing - a status icon just added, say - can let a double-click go by
    await expect(async () => {
        const at = await onScreen(page, { x: centre.x, y: centre.y });
        await page.mouse.dblclick(at.x, at.y);
        await expect(sheet).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 15_000 });
    return sheet;
}

/** Where a token's center is on the page. */
async function tokenOnScreen(page: Page, tokenId: string): Promise<Point> {
    const centre = await page.evaluate((tokenId) => canvas.tokens.get(tokenId)?.center ?? null, tokenId);
    if (!centre) throw new Error(`No token ${tokenId} on the canvas`);
    return onScreen(page, { x: centre.x, y: centre.y });
}

/**
 * Select a token by clicking it, as the one the user acts with. With `add`, shift-click it, to
 * select it alongside those already selected.
 */
export async function selectToken(page: Page, tokenId: string, { add = false } = {}): Promise<void> {
    const controlled = (id: string) => canvas.tokens.controlled.some((t: any) => t.id === id);
    await expect(async () => {
        const at = await tokenOnScreen(page, tokenId);
        if (add) await page.keyboard.down("Shift");
        await page.mouse.click(at.x, at.y);
        if (add) await page.keyboard.up("Shift");
        expect(await page.evaluate(controlled, tokenId)).toBe(true);
    }).toPass({ timeout: 15_000 });
}

/** Target a token: point at it and press T. */
export async function targetToken(page: Page, tokenId: string): Promise<void> {
    const targeted = (id: string) => [...game.user.targets].some((t: any) => t.id === id);
    await expect(async () => {
        const at = await tokenOnScreen(page, tokenId);
        await page.mouse.move(at.x, at.y);
        await page.keyboard.press("t");
        expect(await page.evaluate(targeted, tokenId)).toBe(true);
    }).toPass({ timeout: 15_000 });
}

/** View a scene from the scene navigation bar, and wait for it to be drawn. */
export async function viewScene(page: Page, scene: Uuid): Promise<void> {
    // scenes other than the active one are listed only once the bar is expanded
    const entry = page.locator(`#scene-navigation [data-scene-id="${idOf(scene)}"]`);
    if (!(await entry.isVisible())) await page.locator("#scene-navigation-expand").click();
    await entry.click();
    const drawn = (id: string) => canvas.ready && canvas.scene?.id === id;
    await page.waitForFunction(drawn, idOf(scene));
}

/** Use one of the tools in the token controls, found by the title it shows. */
export async function useTokenTool(page: Page, title: string): Promise<void> {
    await page.locator('#scene-controls-layers button[data-control="tokens"]').click();
    await page.locator("#scene-controls-tools").getByRole("button", { name: title, exact: true }).click();
}

/** Use one of the tools in the module's scene control group, found by the title it shows. */
export async function useModuleTool(page: Page, title: string): Promise<void> {
    await page.locator(`#scene-controls-layers button[data-control="${MODULE_ID}"]`).click();
    await page.locator("#scene-controls-tools").getByRole("button", { name: title, exact: true }).click();
}
