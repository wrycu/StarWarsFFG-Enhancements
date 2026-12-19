import { test, expect } from "../support/fixtures";
import { dropActor, selectToken, useTokenTool } from "../support/pages/canvas";
import { dismissPermanentNotifications } from "../support/pages/sheets";

/**
 * The hologram toggle in the token controls, which dresses the selected tokens in Token Magic FX
 * filters - and takes them off again.
 *
 * Token Magic FX is off in the test world; the tests turn it on for themselves where it is installed.
 */

const TOGGLE = "Toggle Hologram conversion";
const TOKEN_MAGIC = "tokenmagic";
/** The filters the hologram is made of. */
const HOLOGRAM = ["hologram", "myGlow", "myLines", "myAdjust"];

/** A token on the scene. */
async function token(page, world, label) {
    return dropActor(page, await world.actor({ actor: "character", label }));
}

/** The ids of the Token Magic filters on a token. */
function filtersOn(page, tokenId) {
    return page.evaluate((id) => {
        const filters = canvas.tokens.get(id).document.getFlag("tokenmagic", "filters") ?? [];
        return filters.map((f) => f.tmFilters.tmFilterId).sort();
    }, tokenId);
}

/** A notification on screen. */
const notice = (page, text) => page.locator("#notifications .notification", { hasText: text });

test.beforeEach(async ({ page, world }) => {
    await world.scene();
    await dismissPermanentNotifications(page);
});

test("without Token Magic FX, it says the toggle needs it", async ({ page, world }) => {
    if (await world.hasModule(TOKEN_MAGIC)) await world.setModuleActive(TOKEN_MAGIC, false);
    await selectToken(page, await token(page, world, "holo"));
    await useTokenTool(page, TOGGLE);

    await expect(notice(page, "You must install and enable Token Magic FX")).toBeVisible();
});

test.describe("with Token Magic FX", () => {
    test.beforeEach(async ({ page, world }) => {
        test.skip(!(await world.hasModule(TOKEN_MAGIC)), "Token Magic FX is not installed in this Foundry");
        await world.setModuleActive(TOKEN_MAGIC, true);
        await dismissPermanentNotifications(page);
    });

    test("without a token selected, it asks for one", async ({ page }) => {
        await useTokenTool(page, TOGGLE);

        await expect(notice(page, "You must select at least one token")).toBeVisible();
    });

    test("a token is made a hologram, and back, its own filters left alone", async ({ page, world }) => {
        const holo = await token(page, world, "holo");
        // a filter of the token's own, which is no part of the hologram
        await page.evaluate(async (id) => {
            const own = [{ filterType: "glow", filterId: "own", color: 0xff0000 }];
            await TokenMagic.addUpdateFilters(canvas.tokens.get(id), own);
        }, holo);
        await selectToken(page, holo);

        await useTokenTool(page, TOGGLE);
        await expect.poll(() => filtersOn(page, holo)).toEqual([...HOLOGRAM, "own"].sort());

        await useTokenTool(page, TOGGLE);
        await expect.poll(() => filtersOn(page, holo)).toEqual(["own"]);
    });

    test("each selected token is toggled on its own", async ({ page, world }) => {
        const already = await token(page, world, "already");
        const plain = await token(page, world, "plain");
        await selectToken(page, already);
        await useTokenTool(page, TOGGLE);
        await expect.poll(() => filtersOn(page, already)).toEqual([...HOLOGRAM].sort());

        await selectToken(page, plain, { add: true });
        await useTokenTool(page, TOGGLE);

        await expect.poll(() => filtersOn(page, plain)).toEqual([...HOLOGRAM].sort());
        await expect.poll(() => filtersOn(page, already)).toEqual([]);
    });
});
