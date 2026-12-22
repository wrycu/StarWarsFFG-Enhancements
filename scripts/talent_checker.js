import { log_msg as log } from "./util.js";

let module_name = "talent_checker";

export function init() {
    log(module_name, "Initializing");
    game.settings.registerMenu("ffg-star-wars-enhancements", "talent_checker_UISettings", {
        name: game.i18n.localize("ffg-star-wars-enhancements.talent-checker.conf"),
        hint: game.i18n.localize("ffg-star-wars-enhancements.talent-checker.conf-hint"),
        label: game.i18n.localize("ffg-star-wars-enhancements.talent-checker.ui.label"),
        icon: "fas fa-cut",
        type: talent_checker_UISettings,
        restricted: true,
    });
    game.settings.register("ffg-star-wars-enhancements", "talent-checker-enable", {
        module: "ffg-star-wars-enhancements",
        name: game.i18n.localize("ffg-star-wars-enhancements.talent-checker.enable"),
        hint: game.i18n.localize("ffg-star-wars-enhancements.talent-checker.enable-hint"),
        scope: "world",
        config: false,
        type: Boolean,
        default: false,
    });
    game.settings.register("ffg-star-wars-enhancements", "talent-checker-status", {
        module: "ffg-star-wars-enhancements",
        name: game.i18n.localize("ffg-star-wars-enhancements.talent-checker.status"),
        hint: game.i18n.localize("ffg-star-wars-enhancements.talent-checker.status-hint"),
        scope: "world",
        config: false,
        type: String,
        filePicker: "image",
        default: "icons/svg/regen.svg",
    });
    game.settings.register("ffg-star-wars-enhancements", "minionsize-sync-enable", {
        module: "ffg-star-wars-enhancements",
        name: game.i18n.localize("ffg-star-wars-enhancements.minionsize-sync-enable"),
        hint: game.i18n.localize("ffg-star-wars-enhancements.minionsize-sync-enable-hint"),
        scope: "world",
        config: false,
        type: Boolean,
        default: false,
    });
    game.settings.register("ffg-star-wars-enhancements", "minionsize-sync-status", {
        module: "ffg-star-wars-enhancements",
        name: game.i18n.localize("ffg-star-wars-enhancements.minionsize-sync-status"),
        hint: game.i18n.localize("ffg-star-wars-enhancements.minionsize-sync-status-hint"),
        scope: "world",
        config: false,
        type: String,
        filePicker: "image",
        default: "modules/ffg-star-wars-enhancements/artwork/minionsize.png",
    });
    game.settings.register("ffg-star-wars-enhancements", "minionsize-sync-status-zero", {
        module: "ffg-star-wars-enhancements",
        name: game.i18n.localize("ffg-star-wars-enhancements.minionsize-sync-status-zero"),
        hint: game.i18n.localize("ffg-star-wars-enhancements.minionsize-sync-status-zero-hint"),
        scope: "world",
        config: false,
        type: String,
        filePicker: "image",
        default: "modules/ffg-star-wars-enhancements/artwork/minionskull.png",
    });
    game.settings.register("ffg-star-wars-enhancements", "stimpack-sync-enable", {
        module: "ffg-star-wars-enhancements",
        name: game.i18n.localize("ffg-star-wars-enhancements.stimpack-sync-enable"),
        hint: game.i18n.localize("ffg-star-wars-enhancements.stimpack-sync-enable-hint"),
        scope: "world",
        config: false,
        type: Boolean,
        default: true,
    });
    game.settings.register("ffg-star-wars-enhancements", "stimpack-sync-status", {
        module: "ffg-star-wars-enhancements",
        name: game.i18n.localize("ffg-star-wars-enhancements.stimpack-sync-status"),
        hint: game.i18n.localize("ffg-star-wars-enhancements.stimpack-sync-status-hint"),
        scope: "world",
        config: false,
        type: String,
        filePicker: "image",
        default: "modules/ffg-star-wars-enhancements/artwork/stimpack.png",
    });
    log(module_name, "Done initializing");
}

export function talent_checker() {
    Hooks.on("canvasReady", async (canvas) => {
        if (game.user.isGM) {
            log(module_name, "Detected scene load.");
            for (let i = 0; i < canvas.tokens.placeables.length; i++) {
                // begin javascript sucks
                let actor = game.actors.get(canvas.tokens.placeables[i].actor?.id);
                if (!actor) {
                    continue;
                }
                let token = canvas.tokens.placeables[i];
                if (game.settings.get("ffg-star-wars-enhancements", "talent-checker-enable")) {
                    log(module_name, "Found token " + actor.name + "; searching for Adversary talent");
                    let ranks = get_ranks(actor);
                    await update_status(
                        token,
                        ranks,
                        game.settings.get("ffg-star-wars-enhancements", "talent-checker-status"),
                        game.i18n.localize("ffg-star-wars-enhancements.talent-checker.effect")
                    );
                }
                if (game.settings.get("ffg-star-wars-enhancements", "stimpack-sync-enable") && window.EffectCounter) {
                    let stimpack_used = get_stimpack_used(actor);
                    if (stimpack_used !== null) {
                        log(module_name, "Actor " + actor.name + " has used " + stimpack_used + "stimpacks");
                        await update_status(
                            token,
                            stimpack_used,
                            game.settings.get("ffg-star-wars-enhancements", "stimpack-sync-status"),
                            game.i18n.localize("ffg-star-wars-enhancements.stimpack-sync-effect")
                        );
                    }
                }
            }
        }
    });

    Hooks.on("createToken", async (scene, token, ...args) => {
        if (game.user.isGM) {
            let token_id = scene._id;
            // begin javascript sucks
            let actor_data = find_actor(token_id);
            let actor = actor_data[0];
            let token = actor_data[1];
            // end javascript sucks
            if (game.settings.get("ffg-star-wars-enhancements", "talent-checker-enable")) {
                let ranks = get_ranks(actor);
                await update_status(
                    token,
                    ranks,
                    game.settings.get("ffg-star-wars-enhancements", "talent-checker-status"),
                    game.i18n.localize("ffg-star-wars-enhancements.talent-checker.effect")
                );
            }
            if (game.settings.get("ffg-star-wars-enhancements", "stimpack-sync-enable") && window.EffectCounter) {
                let stimpack_used = get_stimpack_used(actor);
                if (stimpack_used !== null && stimpack_used !== undefined) {
                    log(module_name, "Actor " + actor.name + " has used " + stimpack_used + " stimpacks");
                    await update_status(
                        token,
                        stimpack_used,
                        game.settings.get("ffg-star-wars-enhancements", "stimpack-sync-status"),
                        game.i18n.localize("ffg-star-wars-enhancements.stimpack-sync-effect")
                    );
                }
            }
        }
    });
}

function get_stimpack_used(actor) {
    if (actor.type === "character") {
        log(module_name, "Found actor being added: " + actor.name);
        return actor?.system?.stats?.medical?.uses;
    } else {
        log(module_name, "Found non-actor group being added: " + actor.name);
        return null;
    }
}

function find_actor(token_id) {
    for (let i = 0; i < game.canvas.tokens.placeables.length; i++) {
        if (game.canvas.tokens.placeables[i].id === token_id) {
            return [game.actors.get(game.canvas.tokens.placeables[i].actor.id), game.canvas.tokens.placeables[i]];
        }
    }
}

function get_ranks(actor) {
    let actor_items = actor.items.filter((item) => item);
    let ranks = 0;
    for (let x = 0; x < actor_items.length; x++) {
        let item = actor_items[x];
        if (item.type === "talent" && item.name === "Adversary") {
            ranks += item.system.ranks.current;
        }
    }
    log(module_name, "Found " + ranks + " ranks of Adversary");
    return ranks;
}

/** The last update queued for each actor's icon, so updates to one icon run one after another. */
const status_updates = new Map();

/**
 * Show a count on one of a token's status icons, or take the icon away when the count is 0.
 *
 * The icon is an effect on the token's actor, found by its image. Status Icon Counters draws the
 * count on it. The count is set through its API: it sets up its data on an effect it sees made, and
 * leaves alone one that already carries its flags - which then never shows a number.
 *
 * Foundry only draws an effect on the token when its showIcon says to: by default that needs a
 * duration, which these effects do not have.
 *
 * Tokens linked to one actor share its effects, and each of them asks for the icon. Run at once,
 * every call would find no effect and make one, so the calls for one actor's icon are queued.
 */
export function update_status(token, count, icon_path, name) {
    let actor = token?.actor;
    if (!actor) {
        return Promise.resolve();
    }
    const key = actor.uuid + "|" + icon_path;
    const previous = status_updates.get(key) ?? Promise.resolve();
    const next = previous.then(() => apply_status(actor, count, icon_path, name));
    const settled = next.catch((error) => log(module_name, "Failed to update status " + icon_path + ": " + error));
    status_updates.set(key, settled);
    settled.then(() => {
        if (status_updates.get(key) === settled) {
            status_updates.delete(key);
        }
    });
    return next;
}

async function apply_status(actor, count, icon_path, name) {
    const ALWAYS = CONST.ACTIVE_EFFECT_SHOW_ICON.ALWAYS;
    let [effect, ...extra] = actor.effects.filter((e) => e.img === icon_path);
    // copies left by earlier versions, which raced to make the icon for every linked token
    if (extra.length) {
        log(module_name, "Removing " + extra.length + " duplicate status " + icon_path + " from " + actor.name);
        const ids = extra.map((e) => e.id);
        await actor.deleteEmbeddedDocuments("ActiveEffect", ids);
    }
    if (!count) {
        log(module_name, "Removing status " + icon_path + " from " + actor.name);
        await effect?.delete();
    } else if (!effect) {
        log(module_name, "Adding status " + icon_path + " to " + actor.name + " with count " + count);
        let data = { name: name, img: icon_path, showIcon: ALWAYS };
        let [created] = await actor.createEmbeddedDocuments("ActiveEffect", [data]);
        // without Status Icon Counters there is no count to show - the icon alone will do
        await created?.statusCounter?.setValue(count);
    } else {
        log(module_name, "Setting status " + icon_path + " on " + actor.name + " to " + count);
        // an effect made by an earlier version is left at the default, which draws nothing
        if (effect.showIcon !== ALWAYS) {
            await effect.update({ showIcon: ALWAYS });
        }
        // without Status Icon Counters there is no count to show - the icon alone will do
        await effect.statusCounter?.setValue(count);
    }
}

class talent_checker_UISettings extends FormApplication {
    /** @override */
    static get defaultOptions() {
        return foundry.utils.mergeObject(super.defaultOptions, {
            id: "talent-checker",
            classes: ["starwarsffg", "data-import"],
            title: `${game.i18n.localize("ffg-star-wars-enhancements.talent-checker.title")}`,
            template: "modules/ffg-star-wars-enhancements/templates/settings.html",
        });
    }

    getData(options) {
        const gs = game.settings;
        const canConfigure = game.user.can("SETTINGS_MODIFY");

        const data = {
            system: { title: game.system.title, menus: [], settings: [] },
        };

        // Classify all settings
        for (let setting of gs.settings.values()) {
            // Exclude settings the user cannot change
            if (
                (!setting.key.includes("talent-checker-") &&
                    !setting.key.includes("minionsize-sync-") &&
                    !setting.key.includes("stimpack-sync-")) ||
                (!canConfigure && setting.scope !== "client")
            )
                continue;

            // Update setting data
            const s = foundry.utils.duplicate(setting);
            s.name = game.i18n.localize(s.name);
            s.hint = game.i18n.localize(s.hint);
            s.value = game.settings.get(s.module, s.key);
            s.type = setting.type instanceof Function ? setting.type.name : "String";
            s.isCheckbox = setting.type === Boolean;
            s.isSelect = s.choices !== undefined;
            s.isRange = setting.type === Number && s.range;
            s.isFilePicker = setting.valueType === "FilePicker";

            // Classify setting
            const name = s.module;
            if (
                s.key.includes("talent-checker-") ||
                s.key.includes("minionsize-sync-") ||
                s.key.includes("stimpack-sync-")
            )
                data.system.settings.push(s);
        }

        // Return data
        return {
            user: game.user,
            canConfigure: canConfigure,
            systemTitle: game.system.title,
            data: data,
        };
    }

    activateListeners(html) {
        super.activateListeners(html);
        html.find(".submenu button").click(this._onClickSubmenu.bind(this));
        html.find('button[name="reset"]').click(this._onResetDefaults.bind(this));
        html.find("button.filepicker").click(this._onFilePicker.bind(this));
    }

    /**
     * Handle activating the button to configure User Role permissions
     * @param event {Event}   The initial button click event
     * @private
     */
    _onClickSubmenu(event) {
        event.preventDefault();
        const menu = game.settings.menus.get(event.currentTarget.dataset.key);
        if (!menu) return ui.notifications.error("No submenu found for the provided key");
        const app = new menu.type();
        return app.render(true);
    }

    /* -------------------------------------------- */

    /**
     * Handle button click to reset default settings
     * @param event {Event}   The initial button click event
     * @private
     */
    _onResetDefaults(event) {
        event.preventDefault();
        const button = event.currentTarget;
        const form = button.form;
        for (let [k, v] of game.settings.settings.entries()) {
            if (!v.config) {
                let input = form[k];
                if (input && input.type === "checkbox") {
                    input.checked = v.default;
                } else if (input) {
                    input.value = v.default;
                }
            }
        }
    }

    /* -------------------------------------------- */

    _onFilePicker(event) {
        event.preventDefault();

        const fp = new FilePicker({
            type: "image",
            callback: (path) => {
                $(event.currentTarget).prev().val(path);
                //this._onSubmit(event);
            },
            top: this.position.top + 40,
            left: this.position.left + 10,
        });
        return fp.browse();
    }

    /* -------------------------------------------- */

    /** @override */
    async _updateObject(event, formData) {
        for (let [k, v] of Object.entries(foundry.utils.flattenObject(formData))) {
            let s = game.settings.settings.get(k);
            let current = game.settings.get(s.module, s.key);
            if (v !== current) {
                await game.settings.set(s.module, s.key, v);
            }
        }
    }
}
