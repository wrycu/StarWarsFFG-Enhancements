import { test, expect } from "../support/fixtures";
import { idOf, readModuleFlag, setModuleFlag } from "../support/flags";
import { editItem, openActorSheet, rollSkill } from "../support/pages/sheets";

/**
 * Talent skill association: a talent sheet picks the skills a talent applies to, and a roll of
 * one of those skills lists the talent on its chat card.
 */

const SETTING = "talent-skill-association";
const FLAG = "associatedSkill";

/** A character with talents, each built with its own name and the given ranks. */
async function withTalents(world, talents) {
    const ctx = await world.build({ actor: "character", label: "talents" });
    const built = [];
    for (const { label, ranks } of talents) {
        const itemOverrides = ranks ? { ranks: { ranked: true, current: ranks } } : {};
        built.push(await world.addItem(ctx, { item: "talent", label, itemOverrides }));
    }
    return { ctx, talents: built };
}

/** The chat card of the newest roll of a skill. */
function rollCard(page, skill) {
    const messages = page.locator("#chat .chat-message");
    return messages.filter({ hasText: `Rolling ${skill}...` }).last();
}

test.describe("on a talent's sheet", () => {
    test("skills can be associated, added and removed", async ({ page, world }) => {
        const { ctx, talents } = await withTalents(world, [{ label: "grit" }]);
        const [talent] = talents;
        const flag = () => readModuleFlag(page, talent.item, FLAG);

        const sheet = await openActorSheet(page, ctx.actor, "talents");
        const talentSheet = await editItem(page, sheet, talent.item);
        const block = talentSheet.locator(".effg-associated-skill");

        await block.locator(".effg-skill-select").selectOption("Brawl");
        await expect.poll(flag).toEqual(["Brawl"]);

        await block.locator(".effg-skill-add").click();
        await expect(block.locator(".effg-skill-select")).toHaveCount(2);
        await block.locator(".effg-skill-select").nth(1).selectOption("Melee");
        await expect.poll(flag).toEqual(["Brawl", "Melee"]);

        await block.locator('.effg-skill-remove[data-index="0"]').click();
        await expect.poll(flag).toEqual(["Melee"]);
        await expect(block.locator(".effg-skill-select")).toHaveCount(1);
        await expect(block.locator(".effg-skill-select")).toHaveValue("Melee");
    });

    test("switched off, there is nothing to pick", async ({ page, world }) => {
        await world.setModuleSetting(SETTING, false);
        const { ctx, talents } = await withTalents(world, [{ label: "grit" }]);

        const sheet = await openActorSheet(page, ctx.actor, "talents");
        const talentSheet = await editItem(page, sheet, talents[0].item);
        await expect(talentSheet.locator(".header-fields")).toBeVisible();
        await expect(talentSheet.locator(".effg-associated-skill")).toHaveCount(0);
    });
});

test.describe("on a roll's chat card", () => {
    test("the talents for the rolled skill are listed, and only those", async ({ page, world }) => {
        const { ctx, talents } = await withTalents(world, [{ label: "brawler" }, { label: "fencer" }]);
        const [brawler, fencer] = talents;
        await setModuleFlag(page, brawler.item, FLAG, ["Brawl"]);
        await setModuleFlag(page, fencer.item, FLAG, ["Melee"]);

        const sheet = await openActorSheet(page, ctx.actor, "characteristics");
        await rollSkill(page, sheet, "Brawl");

        await expect(rollCard(page, "Brawl").locator(".effg-talent-pill")).toHaveText([brawler.itemName]);
    });

    test("a ranked talent shows its rank", async ({ page, world }) => {
        const { ctx, talents } = await withTalents(world, [{ label: "toughened", ranks: 2 }]);
        await setModuleFlag(page, talents[0].item, FLAG, ["Brawl"]);

        const sheet = await openActorSheet(page, ctx.actor, "characteristics");
        await rollSkill(page, sheet, "Brawl");

        await expect(rollCard(page, "Brawl").locator(".effg-talent-pill")).toHaveText([`${talents[0].itemName} 2`]);
    });

    test("a learned talent in a specialization tree counts too", async ({ page, world }) => {
        const ctx = await world.build({
            actor: "character",
            item: "specialization",
            label: "talents",
            talents: [{ name: "Tree Brawler", attributes: [] }],
        });
        await page.evaluate(
            async ({ uuid, flag }) => {
                const spec = await fromUuid(uuid);
                const [key] = Object.entries(spec.system.talents).find(([, t]) => t.name === "Tree Brawler");
                await spec.update({
                    [`system.talents.${key}.flags.ffg-star-wars-enhancements`]: { [flag]: ["Brawl"] },
                });
            },
            { uuid: ctx.item, flag: FLAG }
        );

        const sheet = await openActorSheet(page, ctx.actor, "characteristics");
        await rollSkill(page, sheet, "Brawl");

        await expect(rollCard(page, "Brawl").locator(".effg-talent-pill")).toHaveText(["Tree Brawler"]);
    });

    test("a talent dropped into a tree brings the skills set on it", async ({ page, world }) => {
        const ctx = await world.build({
            actor: "character",
            item: "specialization",
            label: "talents",
            talents: [{ name: "Placeholder", attributes: [] }],
        });
        const talent = await world.dropTalent(ctx, "talent0", { name: "dropped-brawler" });
        await setModuleFlag(page, talent, FLAG, ["Brawl"]);
        const name = await page.evaluate(async (uuid) => (await fromUuid(uuid)).name, talent);

        const sheet = await openActorSheet(page, ctx.actor, "characteristics");
        await rollSkill(page, sheet, "Brawl");

        await expect(rollCard(page, "Brawl").locator(".effg-talent-pill")).toHaveText([name]);
    });

    test("a tree talent linked to a compendium talent, as the importer links it, uses its skills", async ({
        page,
        world,
    }) => {
        const ctx = await world.build({
            actor: "character",
            item: "specialization",
            label: "talents",
            talents: [{ name: "Pack Brawler", attributes: [] }],
        });
        const talent = await world.item({ item: "talent", origin: "compendium", label: "pack-brawler" });
        await setModuleFlag(page, talent, FLAG, ["Brawl"]);
        // the Oggdude importer records the talent's id but not the pack it is in
        await page.evaluate(
            async ({ spec, itemId }) => (await fromUuid(spec)).update({ "system.talents.talent0.itemId": itemId }),
            { spec: ctx.item, itemId: idOf(talent) }
        );

        const sheet = await openActorSheet(page, ctx.actor, "characteristics");
        await rollSkill(page, sheet, "Brawl");

        await expect(rollCard(page, "Brawl").locator(".effg-talent-pill")).toHaveText(["Pack Brawler"]);
    });

    test("a tree talent with no link uses the skills of the world talent it is named after", async ({
        page,
        world,
    }) => {
        const talent = await world.item({ item: "talent", label: "namesake-brawler" });
        await setModuleFlag(page, talent, FLAG, ["Brawl"]);
        const name = await page.evaluate(async (uuid) => (await fromUuid(uuid)).name, talent);
        const ctx = await world.build({
            actor: "character",
            item: "specialization",
            label: "talents",
            talents: [{ name, attributes: [] }],
        });

        const sheet = await openActorSheet(page, ctx.actor, "characteristics");
        await rollSkill(page, sheet, "Brawl");

        await expect(rollCard(page, "Brawl").locator(".effg-talent-pill")).toHaveText([name]);
    });

    test("switched off, no talents are listed", async ({ page, world }) => {
        const { ctx, talents } = await withTalents(world, [{ label: "brawler" }]);
        await setModuleFlag(page, talents[0].item, FLAG, ["Brawl"]);
        await world.setModuleSetting(SETTING, false);

        const sheet = await openActorSheet(page, ctx.actor, "characteristics");
        await rollSkill(page, sheet, "Brawl");

        await expect(rollCard(page, "Brawl")).toBeAttached();
        await expect(rollCard(page, "Brawl").locator(".effg-talent-pill")).toHaveCount(0);
    });
});
