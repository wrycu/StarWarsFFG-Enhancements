import fs from "node:fs";
import path from "node:path";

/** This module's id, as Foundry knows it. */
export const MODULE_ID = "ffg-star-wars-enhancements";

/**
 * Modules the world must have enabled: this one, and what module.json says it requires. Read from
 * the manifest rather than repeated here, so adding a dependency does not also mean editing this.
 */
export const REQUIRED_MODULES: string[] = [
    MODULE_ID,
    ...JSON.parse(fs.readFileSync(path.resolve(__dirname, "../../module.json"), "utf8")).relationships.requires.map(
        (r: { id: string }) => r.id
    ),
];
