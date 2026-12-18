// @ts-check
import { defineConfig, devices } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

/**
 * Read environment variables from a local .env file, which is not checked in.
 * Copy .env.example to .env and point FOUNDRY_URL at your own Foundry server.
 *
 * Parsed here rather than via dotenv so that a fresh clone needs no extra install step.
 */
const envPath = path.resolve(__dirname, ".env");
const envFound = fs.existsSync(envPath);
if (envFound) {
    for (const line of fs.readFileSync(envPath, "utf8").split("\n")) {
        const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
        // a real environment variable wins over the file, so one-off runs can override it
        if (match && !(match[1] in process.env)) {
            process.env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, "$2");
        }
    }
}

/*
 * Base URL of the Foundry server under test - scheme, host and port, with no trailing path.
 *
 * Deliberately has no default: a wrong fallback turns a misconfigured FOUNDRY_URL into a
 * connection timeout thirty seconds into globalSetup, which reads as a broken test.
 */
const baseURL = process.env.FOUNDRY_URL;
if (!baseURL) {
    throw new Error(
        "FOUNDRY_URL is not set.\n" +
            `  .env path : ${envPath} (${envFound ? "found" : "MISSING"})\n` +
            "  Copy .env.example to .env and set FOUNDRY_URL to your Foundry server."
    );
}

/**
 * Suites that change a world setting, and so are kept out of the default run. They reload the page
 * and, if a run is cut short before teardown, leave the world changed for every run after it.
 * Opt in with `--project=non-default-settings`. The system's fixtures give this project a canvas.
 */
const NON_DEFAULT_SETTINGS = [];

/**
 * Suites that put a scene on the canvas. The module's scene controls only exist with a canvas,
 * so anything that drives them through the UI belongs here.
 */
const CANVAS = [
    "**/opening-crawl.spec.js",
    "**/scene-controls.spec.js",
    "**/talent-bulk-update.spec.js",
    "**/token-status.spec.js",
    "**/title-cards.spec.js",
    "**/hyperspace.spec.js",
    "**/shop.spec.js",
    "**/attack-animations.spec.js",
    "**/hologram.spec.js",
];

/* Force GPU locally, do not force in CI (which has no GPU) */
const launchArgs = process.env.CI ? [] : ["--ignore-gpu-blocklist", "--use-gl=angle", "--use-angle=gl-egl"];

const browser = {
    ...devices["Desktop Chrome"],
    viewport: { width: 1440, height: 900 },
    launchOptions: { args: launchArgs },
};

/**
 * @see https://playwright.dev/docs/test-configuration
 */
export default defineConfig({
    testDir: "./tests",
    testMatch: "**/*.spec.js",
    globalSetup: require.resolve("./tests/support/global-setup.ts"),
    /* Foundry is one shared world, so tests cannot run side by side */
    fullyParallel: false,
    workers: 1,
    forbidOnly: !!process.env.CI,
    retries: process.env.CI ? 2 : 0,
    /* Extend timeout for CI, which has no GPU */
    timeout: process.env.CI ? 120_000 : 30_000,
    /* The report opens itself on a failed local run; CI uploads it as an artifact instead, and lists each test and
       its time in the log as it goes */
    reporter: process.env.CI ? [["github"], ["list"], ["html", { open: "never" }]] : [["html", { open: "on-failure" }]],
    use: {
        /* Tests navigate with paths only ('/game'), which resolve against this. */
        baseURL,
        /*
         * Saved auth state, written by globalSetup. Under tests/system because the system's
         * fixtures read it from beside themselves (`../.auth/state.json`).
         */
        storageState: path.resolve(__dirname, "tests/system/.auth/state.json"),
        trace: "on-first-retry",
        video: "on-first-retry",
        /* Bounded, so a control that never appears names its selector instead of eating the test timeout */
        actionTimeout: process.env.CI ? 30_000 : 10_000,
    },
    projects: [
        {
            name: "chromium",
            testIgnore: [...NON_DEFAULT_SETTINGS, ...CANVAS],
            use: browser,
        },
        {
            /* A project of its own because turning the canvas on or off costs a page reload */
            name: "canvas",
            testMatch: CANVAS,
            testIgnore: NON_DEFAULT_SETTINGS,
            use: browser,
        },
        {
            name: "non-default-settings",
            testMatch: NON_DEFAULT_SETTINGS,
            use: browser,
        },
    ],
    expect: {
        timeout: process.env.CI ? 15_000 : 5_000,
    },
});
