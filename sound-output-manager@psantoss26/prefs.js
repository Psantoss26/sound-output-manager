import Adw from 'gi://Adw';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences, gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

function parseJson(text) {
    try {
        const value = JSON.parse(text);
        return value && typeof value === 'object' ? value : {};
    } catch {
        return {};
    }
}

export default class SoundOutputManagerPrefs extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        window._settings = settings;
        window.set_default_size(640, 560);

        const page = new Adw.PreferencesPage({
            title: _('Salidas'),
            icon_name: 'audio-speakers-symbolic',
        });
        window.add(page);

        const group = new Adw.PreferencesGroup({
            title: _('Salidas de sonido'),
            description: _('Escribe un nombre y pulsa Intro para renombrar. Apaga el interruptor para ocultar la salida del menú de ajustes rápidos.'),
        });
        page.add(group);

        let rows = [];
        const rebuild = () => {
            for (const row of rows)
                group.remove(row);
            rows = [];

            const known = parseJson(settings.get_string('known-devices'));
            const overrides = parseJson(settings.get_string('overrides'));
            const keys = Object.keys(known).sort((a, b) =>
                known[a].label.localeCompare(known[b].label));

            if (keys.length === 0) {
                const empty = new Adw.ActionRow({
                    title: _('Aún no hay salidas detectadas'),
                    subtitle: _('Abre el menú de sonido de los ajustes rápidos una vez con la extensión activa.'),
                });
                group.add(empty);
                rows.push(empty);
                return;
            }

            for (const key of keys)
                rows.push(this._addRow(group, settings, key, known[key], overrides[key] ?? {}));
        };

        const ids = [
            settings.connect('changed::known-devices', rebuild),
        ];
        window.connect('close-request', () => {
            for (const id of ids)
                settings.disconnect(id);
            return false;
        });
        rebuild();
    }

    _addRow(group, settings, key, info, override) {
        const row = new Adw.EntryRow({
            title: info.label,
            text: override.name ?? '',
            show_apply_button: true,
        });
        row.set_tooltip_text(key);

        const update = changes => {
            const overrides = parseJson(settings.get_string('overrides'));
            const next = {...(overrides[key] ?? {}), ...changes};
            if (!next.name)
                delete next.name;
            if (!next.hidden)
                delete next.hidden;
            if (Object.keys(next).length)
                overrides[key] = next;
            else
                delete overrides[key];
            settings.set_string('overrides', JSON.stringify(overrides));
        };

        row.connect('apply', () => update({name: row.text.trim()}));

        const visible = new Gtk.Switch({
            active: !override.hidden,
            valign: Gtk.Align.CENTER,
            tooltip_text: _('Mostrar en el menú'),
        });
        visible.connect('notify::active', () => update({hidden: !visible.active}));
        row.add_suffix(visible);

        const forget = new Gtk.Button({
            icon_name: 'user-trash-symbolic',
            valign: Gtk.Align.CENTER,
            tooltip_text: _('Olvidar este dispositivo (vuelve a aparecer si está conectado)'),
            css_classes: ['flat'],
        });
        forget.connect('clicked', () => {
            const overrides = parseJson(settings.get_string('overrides'));
            delete overrides[key];
            settings.set_string('overrides', JSON.stringify(overrides));
            const known = parseJson(settings.get_string('known-devices'));
            delete known[key];
            settings.set_string('known-devices', JSON.stringify(known));
        });
        row.add_suffix(forget);

        group.add(row);
        return row;
    }
}
