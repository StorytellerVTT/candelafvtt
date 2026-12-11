// Actor and Item sheets share a single template per document subtype.
export const CandelaSheet = Base => class extends Base {
    static DEFAULT_OPTIONS = {
        tag: 'form',
        classes: ['candelafvtt', 'sheet'],
        form: { submitOnChange: true, closeOnSubmit: false },
        window: { resizable: true },
        actions: {
            portrait(event, target) {
                if (!this.isEditable) return;
                new foundry.applications.apps.FilePicker.implementation({
                    type: 'image', current: this.document.img,
                    callback: path => this.document.update({ img: path }),
                }).browse();
            },
        },
    };

    async _renderHTML(context) {
        const kind = this.document.documentName.toLowerCase();
        const type = this.document.type.toLowerCase();
        const path = `systems/candelafvtt/templates/${kind}/${kind}-${type}-sheet.hbs`;
        return foundry.applications.handlebars.renderTemplate(path, context);
    }

    _replaceHTML(result, content) {
        content.innerHTML = result;
        for (const nav of content.querySelectorAll('nav.tabs')) {
            const group = nav.dataset.group;
            const active = this.tabGroups[group] ?? nav.querySelector('[data-tab]').dataset.tab;
            this.tabGroups[group] = active;
            for (const el of content.querySelectorAll(`[data-group="${group}"][data-tab]`)) {
                el.classList.toggle('active', el.dataset.tab === active);
            }
        }
    }
};
