import { Action } from '../documents/action.mjs';
import { deepFind } from '../helpers/util.mjs';

import { CANDELAFVTT } from '../helpers/config.mjs';

import { CandelaSheet } from './sheet.mjs';

export class CandelafvttActorSheet extends CandelaSheet(foundry.applications.sheets.ActorSheetV2) {
    static DEFAULT_OPTIONS = {
        classes: ['actor'],
        position: { width: 600, height: 600 },
        dragDrop: [{ dragSelector: 'li[data-item-id]', dropSelector: null }],
    };

    async _prepareContext(options) {
        const context = await super._prepareContext(options);
        context.actor = this.actor;
        context.items = this.actor.items.map(item => item.toObject(false));
        context.system = foundry.utils.deepClone(this.actor.system);
        this._prepareItems(context);
        const fields = this.actor.type === CANDELAFVTT.types.circle
            ? ['biography'] : ['background', 'scars', 'style', 'catalyst', 'question'];
        context.enriched = {};
        for (const field of fields) {
            context.enriched[field] = await foundry.applications.ux.TextEditor.implementation.enrichHTML(
                context.system[field] ?? '', { relativeTo: this.actor, secrets: this.actor.isOwner }
            );
        }
        if (this.actor.type === CANDELAFVTT.types.circle) this._prepareCircleData(context);
        else if (context.system.circle?.uuid) {
            const circle = await foundry.utils.fromUuid(context.system.circle.uuid);
            context.system.circle.name = circle?.name ?? '';
            context.system.circle.color = circle?.system.color ?? '';
        }
        return context;
    }

    /**
     * Prepare circle sheets.
     *
     * @param {Object} context The actor context.
     */
    _prepareCircleData(context) {
        // add image paths
        context.system.illuminationCandleImg = 'systems/candelafvtt/img/illumination_candle.png';
        context.system.flameImg = 'systems/candelafvtt/img/flame.svg';
    }

    /**
     * Organize and classify Items.
     *
     * @param {Object} context The actor context.
     */
    _prepareItems(context) {
        // Initialize containers.
        const gear = [];
        const abilities = [];
        const illuminationKeys = [];

        // Iterate through items, allocating to containers
        for (let i of context.items) {
            if (i.type === CONFIG.CANDELAFVTT.types.gear) {
                gear.push(i);
            }
            // Append to features.
            else if (i.type === CONFIG.CANDELAFVTT.types.ability) {
                abilities.push(i);
            }
            else if (i.type === CONFIG.CANDELAFVTT.types.illuminationKey) {
                illuminationKeys.push(i);
            }
        }

        // Assign and return
        context.gear = gear;
        context.abilities = abilities;
        context.illuminationKeys = illuminationKeys;
    }

    /* -------------------------------------------- */

    /** @override */
    async _onRender(context, options) {
        await super._onRender(context, options);
        const listen = (selector, callback) => {
            for (const el of this.element.querySelectorAll(selector)) {
                el.addEventListener('click', callback.bind(this));
            }
        };
        const itemFor = event => this.actor.items.get(event.currentTarget.closest('[data-item-id]').dataset.itemId);
        listen('.item-edit', event => itemFor(event).sheet.render({ force: true }));
        if (!this.isEditable) return;
        listen('.item-create', this._onItemCreate);
        listen('.item-delete', event => itemFor(event).delete());
        listen('.item-toggle-equip', event => {
            const item = itemFor(event);
            return item.update({ 'system.equipped': !item.system.equipped });
        });
        listen('.illumination-point', this.onIlluminationClick);
        listen('.illumination-reset', this.onIlluminationReset);
        listen('.member-remove', this.onMemberRemove);
        listen('.rollable', this._onRoll);
    }

    async _onDropActor(event, circle) {
        if (this.actor.type !== CANDELAFVTT.types.character || circle.type !== CANDELAFVTT.types.circle)
            return super._onDropActor(event, circle);
        if (!this.isEditable || !circle.isOwner) return null;
        const previous = this.actor.system.circle.uuid;
        const members = circle.system.members;
        if (!members.some(m => m.uuid === this.actor.uuid)) {
            await circle.update({ 'system.members': [...members, { uuid: this.actor.uuid }] });
        }
        await this.actor.update({ 'system.circle': { uuid: circle.uuid, name: circle.name, color: circle.system.color } });
        if (previous && previous !== circle.uuid) {
            const old = await foundry.utils.fromUuid(previous);
            if (old?.isOwner) await old.update({ 'system.members': old.system.members.filter(m => m.uuid !== this.actor.uuid) });
        }
        return circle;
    }

    async _onDropItem(event, item) {
        if (!this.isEditable || item.parent === this.actor ||
            ![CANDELAFVTT.types.role, CANDELAFVTT.types.specialty].includes(item.type))
            return super._onDropItem(event, item);
        const role = item.type === CANDELAFVTT.types.role;
        if (role) {
            const confirmed = await foundry.applications.api.DialogV2.confirm({
                window: { title: 'Change Role' },
                content: '<p>Please confirm you want to change your role. This will also reset your specialty.</p>',
                defaultYes: false,
            });
            if (!confirmed) return null;
        } else if (!this.checkSpecialtyAgainstRole(item.system.roleIdentifier)) {
            ui.notifications.error(game.i18n.localize('CANDELAFVTT.errors-invalid-spec'));
            return null;
        }
        const replaced = this.actor.items.filter(i => i.type === item.type ||
            (role && i.type === CANDELAFVTT.types.specialty)).map(i => i.id);
        const created = await super._onDropItem(event, item);
        if (!created) return null;
        const updates = role ? { 'system.specialty': '', 'system.role': '' } : { 'system.specialty': '' };
        if (!role) {
            for (const [key, value] of Object.entries(item.system.drives)) {
                updates[`system.actionCategories.${key}.drives`] = { max: value, value };
                updates[`system.actionCategories.${key}.resistance.value`] = Math.floor(value / 3);
            }
            for (const [category, actions] of Object.entries(item.system.actionRatings)) {
                for (const [key, value] of Object.entries(actions)) {
                    updates[`system.actionCategories.${category}.actions.${key}.value`] = value;
                }
            }
        }
        await this.actor.update(updates);
        await this.actor.deleteEmbeddedDocuments('Item', replaced);
        return created;
    }

    /**
     * Handle creating a new Owned Item for the actor using initial data defined in the HTML dataset
     * @param {Event} event   The originating click event
     * @private
     */
    async _onItemCreate(event) {
        event.preventDefault();
        const header = event.currentTarget;
        // Get the type of item to create.
        const type = header.dataset.type;
        // Grab any data associated with this control.
        const data = { ...header.dataset };
        // Initialize a default name.
        const name = `New ${type}`;
        // Prepare the item object.
        const itemData = {
            name: name,
            type: type,
            system: data,
        };
        // Remove the type from the dataset since it's in the itemData.type prop.
        delete itemData.system['type'];

        // Finally, create the item!
        return await Item.create(itemData, { parent: this.actor });
    }

    /**
     * Handle clickable rolls.
     * @param {Event} event   The originating click event
     * @private
     */
    _onRoll(event) {
        event.preventDefault();
        const element = event.currentTarget;
        const dataset = element.dataset;

        // Handle item rolls.
        if (dataset.rollType) {
            // normal item roll
            if (dataset.rollType == 'item') {
                const itemId = element.closest('.item').dataset.itemId;
                const item = this.actor.items.get(itemId);
                if (item) return item.roll();

                // action roll, use custom roll
            } else if (dataset.rollType == 'action') {
                const actionId = element.closest('.action').dataset.actionId;
                const actionPath = element.closest('.action').dataset.attribute;
                const action = deepFind(this.actor, actionPath);

                if (action) return Action.rollAction(action, actionId, this.actor);
            }
        }

        // Handle rolls that supply the formula directly.
        if (dataset.roll) {
            let label = dataset.label ? `[ability] ${dataset.label}` : '';
            let roll = new Roll(dataset.roll, this.actor.getRollData());
            roll.toMessage({
                speaker: ChatMessage.getSpeaker({ actor: this.actor }),
                flavor: label,
            });
            return roll;
        }
    }

    /* -------------------------------------------- */

    /**
     * Handle a click on illumination points.
     * @param {Event} event   The originating click event
     * @private
     */
    onIlluminationClick(event) {
        const button = event.currentTarget;
        const value = Number(button.dataset.value);
        const currentValue = this.actor.system.illumination.value;
        let updateData = {};
        // if clicking a selected point, reset it
        if (currentValue == value) {
            updateData['system.illumination.value'] = value - 1;
        } else {
            updateData['system.illumination.value'] = value;
        }
        this.actor.update(updateData);
    }

    /**
     * Handle a click on the illumination reset button.
     * @param {Event} event   The originating click event
     * @private
     */
    onIlluminationReset() {
        let updateData = {};
        updateData['system.illumination.value'] = 0;
        this.actor.update(updateData);
    }

    /**
     * Handle a click on the illumination reset button.
     * @param {Event} event   The originating click event
     * @private
     */
    async onMemberRemove(event) {
        const uuid = event.currentTarget.closest('[data-member-uuid]').dataset.memberUuid;
        const members = this.actor.system.members.filter(member => member.uuid !== uuid);
        await this.actor.update({ 'system.members': members });
        const actor = await foundry.utils.fromUuid(uuid);
        if (actor?.isOwner && actor.system.circle.uuid === this.actor.uuid)
            await actor.update({ 'system.circle': { uuid: '', color: '', name: '' } });
    }

    /**
     * Check if spec role id matches selected role
     * @param {string} specRoleID   The spec id
     * @private
     */
    checkSpecialtyAgainstRole(specRoleID) {
        if (this.actor.system.role && this.actor.system.role.system.identifier == specRoleID) {
            return true;
        }
        return false;
    }
}
