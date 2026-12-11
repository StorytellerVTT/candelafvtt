import { CandelaSheet } from './sheet.mjs';

export class CandelafvttItemSheet extends CandelaSheet(foundry.applications.sheets.ItemSheetV2) {
    static DEFAULT_OPTIONS = { classes: ['item'], position: { width: 520, height: 480 } };

    async _prepareContext(options) {
        const context = await super._prepareContext(options);
        context.item = this.document;
        context.system = this.document.system;
        context.enriched = {
            description: await foundry.applications.ux.TextEditor.implementation.enrichHTML(
                this.document.system.description, { relativeTo: this.document, secrets: this.document.isOwner }
            ),
        };
        return context;
    }
}
