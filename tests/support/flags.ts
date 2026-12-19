import type { Page } from "@playwright/test";
import type { Uuid } from "../system/support/api";
import { MODULE_ID } from "./module";

/** The document id at the end of a uuid, as sheets and directories write it into the DOM. */
export const idOf = (uuid: Uuid): string => uuid.split(".").pop()!;

/**
 * Write one of the module's flags. For setup only: a test of the sheet that writes the flag must
 * go through that sheet.
 */
export async function setModuleFlag(page: Page, uuid: Uuid, key: string, value: unknown): Promise<void> {
    await page.evaluate(async ({ uuid, id, key, value }) => (await fromUuid(uuid)).setFlag(id, key, value), {
        uuid,
        id: MODULE_ID,
        key,
        value,
    });
}

/** Read one of the module's flags, or null when the document or the flag is missing. */
export async function readModuleFlag(page: Page, uuid: Uuid, key: string): Promise<any> {
    return page.evaluate(async ({ uuid, id, key }) => (await fromUuid(uuid))?.getFlag(id, key) ?? null, {
        uuid,
        id: MODULE_ID,
        key,
    });
}
