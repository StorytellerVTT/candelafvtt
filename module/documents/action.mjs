/**
 * Base Action Class
 */
export class Action {
    /**
     * Roll an action
     * @param {any} action   The actual action object
     * @param {string} actionId The key id of the action
     */
    static async rollAction(action, actionId, actor) {
        const result = await this._prepareActionRoll(actionId);
        if (!Array.isArray(result)) return; // dialog canceled
        const [drives, extraGildedDice] = result

        const actionGilded = (action.gilded && action.value > 0) ? 1 : 0
        const normalDice = action.value - actionGilded + drives
        const gildedDice = actionGilded + extraGildedDice
        var dice = []

        if (normalDice > 0) {
            // normal dice
            const die = new foundry.dice.terms.Die({
                number: normalDice,
                faces: 6,
                options: { flavor: normalDice == 1 ? game.i18n.localize(`CANDELAFVTT.oneDieRollFlavorLabel`) : game.i18n.format(`CANDELAFVTT.multipleDiceRollFlavorLabel`, {number: normalDice})},
                modifiers: ['kh'],
            });
            dice = [die]
        }
        if (gildedDice > 0) {
            // gilded dice
            const die = new foundry.dice.terms.Die({
                number: gildedDice,
                faces: 6,
                options: { flavor: gildedDice == 1 ? game.i18n.localize(`CANDELAFVTT.oneGildedDieRollFlavorLabel`) : game.i18n.format(`CANDELAFVTT.multipleGildedDiceRollFlavorLabel`, {number: gildedDice})},
                modifiers: ['kh'],
            });
            if (dice.length > 0) {
                const plus = new foundry.dice.terms.OperatorTerm({ operator: '+' });
                dice.push(plus)
            }
            dice.push(die)
        }

        if (!dice.length) {
            if (action.gilded) {
                // no dice, but still roll one gilded die, one regular die (yes, this is in the rules)
                const gildedDie = new foundry.dice.terms.Die({
                    number: 1,
                    faces: 6,
                    options: { flavor: game.i18n.localize(`CANDELAFVTT.noDiceGildedDieRollFlavorLabel`) }
                });
                dice = [gildedDie]
                const plus = new foundry.dice.terms.OperatorTerm({ operator: '+' });
                dice.push(plus)
                const die = new foundry.dice.terms.Die({
                    number: 1,
                    faces: 6,
                    options: { flavor: game.i18n.localize(`CANDELAFVTT.noDiceNormalDieRollFlavorLabel`) }
                });
                dice.push(die)
            } else {
                // no dice, roll with disadvantage
                const die = new foundry.dice.terms.Die({
                    number: 2,
                    faces: 6,
                    options: { flavor: game.i18n.localize(`CANDELAFVTT.noDiceRollFlavorLabel`) },
                    modifiers: ['kl'],
                });
                dice = [die]
            }
        }

        let r = Roll.fromTerms(dice);
        await r.evaluate();

        // construct chat message
        const speaker = ChatMessage.getSpeaker({ actor });
        const label = `[action] ` + game.i18n.localize(`CANDELAFVTT.${actionId}`);
        const content = await foundry.applications.handlebars.renderTemplate('systems/candelafvtt/templates/chat/roll.hbs', { dice: r.dice.map(die => ({ flavor: die.flavor, total: die.total, results: die.results })) });

        const msg = {
            content: content,
            speaker: speaker,
            flavor: label,
            rolls: [r],
        };

        foundry.audio.AudioHelper.play({ src: 'sounds/dice.wav', volume: 0.8, autoplay: true, loop: false }, true);
        // post to chat
        await ChatMessage.create(ChatMessage.applyMode(msg));

        return r;
    }

    /**
     * Prepare a roll by getting necessary information via user dialog
     * @param {string} actionId The key id of the action
     * @private
     */
    static async _prepareActionRoll(actionId) {
        let title = game.i18n.localize(`CANDELAFVTT.${actionId}`);
        let content = await foundry.applications.handlebars.renderTemplate('systems/candelafvtt/templates/chat/roll-dialog.hbs');
        return foundry.applications.api.DialogV2.prompt({
            window: { title }, content, rejectClose: false,
            ok: {
                label: game.i18n.localize('CANDELAFVTT.roll'),
                callback: (event, button) => {
                    const fields = button.form.elements;
                    return [fields.drives.valueAsNumber || 0, fields.gildedDice.valueAsNumber || 0];
                },
            },
        });
    }
}
