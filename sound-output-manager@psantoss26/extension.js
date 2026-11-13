// Sound Output Manager: renombra y oculta salidas en el menú «Salida de sonido»
// de los ajustes rápidos. No toca PipeWire: solo cambia lo que muestra GNOME.
import GLib from 'gi://GLib';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {Extension, gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';

const WAIT_INTERVAL_MS = 500;
const WAIT_MAX_TRIES = 40;

function parseJson(text) {
    try {
        const value = JSON.parse(text);
        return value && typeof value === 'object' ? value : {};
    } catch {
        return {};
    }
}

// Clave estable de un dispositivo. En las tarjetas, «origin» es la descripción
// de la tarjeta y el puerto no cambia al cambiar de perfil (el id del stream sí,
// y la tarjeta no es accesible desde JS). Sin puerto, usamos el nombre del sink.
export function deviceKey(control, device) {
    const origin = device.get_origin() ?? '';
    const port = device.get_port() ?? '';
    if (port)
        return `${origin}#${port}`;

    const streamId = device.get_stream_id();
    const stream = streamId ? control.lookup_stream_id(streamId) : null;
    if (stream?.get_name())
        return `sink:${stream.get_name()}`;

    return `label:${origin}|${device.get_description() ?? ''}`;
}

function originalLabel(device) {
    const description = device.get_description();
    const origin = device.get_origin();
    return origin ? `${description} – ${origin}` : description;
}

export default class SoundOutputManager extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._overrides = parseJson(this._settings.get_string('overrides'));
        this._settings.connectObject('changed::overrides', () => {
            this._overrides = parseJson(this._settings.get_string('overrides'));
            this._applyAll();
        }, this);
        // Si las preferencias olvidan un dispositivo, recargamos la lista.
        this._settings.connectObject('changed::known-devices', () => {
            if (!this._saveId)
                this._pendingKnown = null;
        }, this);

        this._tries = 0;
        this._attach();
    }

    disable() {
        if (this._waitId) {
            GLib.source_remove(this._waitId);
            this._waitId = 0;
        }
        if (this._saveId) {
            GLib.source_remove(this._saveId);
            this._saveId = 0;
        }
        this._detach();
        this._settings?.disconnectObject(this);
        this._settings = null;
        this._overrides = null;
        this._pendingKnown = null;
    }

    // Los indicadores de ajustes rápidos se crean de forma asíncrona al arrancar.
    _attach() {
        const slider = Main.panel.statusArea.quickSettings?._volumeOutput?._output;
        if (!slider) {
            if (this._tries++ < WAIT_MAX_TRIES) {
                this._waitId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, WAIT_INTERVAL_MS, () => {
                    this._waitId = 0;
                    this._attach();
                    return GLib.SOURCE_REMOVE;
                });
            } else {
                console.warn(`${this.uuid}: no encuentro el control de salida de sonido`);
            }
            return;
        }

        this._slider = slider;
        this._origAddDevice = slider._addDevice;
        this._origSync = slider._sync;

        const self = this;
        slider._addDevice = function (id) {
            self._origAddDevice.call(this, id);
            self._applyOne(id);
            self._updateMenuEnabled();
        };
        slider._sync = function () {
            self._origSync.call(this);
            self._updateMenuEnabled();
        };

        this._manageItem = new PopupMenu.PopupMenuItem(_('Gestionar salidas…'));
        this._manageItem.connect('activate', () => {
            Main.panel.closeQuickSettings?.();
            this.openPreferences();
        });
        // Justo antes de «Configuración de sonido».
        const items = slider.menu._getMenuItems();
        slider.menu.addMenuItem(this._manageItem, Math.max(items.length - 1, 0));

        this._applyAll();
    }

    _detach() {
        const slider = this._slider;
        if (!slider)
            return;

        slider._addDevice = this._origAddDevice;
        slider._sync = this._origSync;
        // Si la clase no tenía método propio en la instancia, quitamos el nuestro.
        if (slider._addDevice === Object.getPrototypeOf(slider)._addDevice)
            delete slider._addDevice;
        if (slider._sync === Object.getPrototypeOf(slider)._sync)
            delete slider._sync;

        for (const item of slider._deviceItems.values()) {
            if (item._somOriginalLabel !== undefined) {
                item.label.text = item._somOriginalLabel;
                delete item._somOriginalLabel;
            }
            item.show();
        }

        this._manageItem?.destroy();
        this._manageItem = null;
        slider._sync();
        this._slider = null;
        this._origAddDevice = null;
        this._origSync = null;
    }

    _applyAll() {
        if (!this._slider)
            return;
        for (const id of this._slider._deviceItems.keys())
            this._applyOne(id);
        this._updateMenuEnabled();
    }

    _applyOne(id) {
        const slider = this._slider;
        const item = slider._deviceItems.get(id);
        const device = slider._lookupDevice(id);
        if (!item || !device)
            return;

        if (item._somOriginalLabel === undefined)
            item._somOriginalLabel = originalLabel(device);

        const key = deviceKey(slider._control, device);
        this._rememberDevice(key, item._somOriginalLabel);

        const override = this._overrides[key] ?? {};
        const name = typeof override.name === 'string' ? override.name.trim() : '';
        item.label.text = name || item._somOriginalLabel;
        item.visible = !override.hidden;
    }

    _updateMenuEnabled() {
        const slider = this._slider;
        if (!slider)
            return;
        let visible = 0;
        for (const item of slider._deviceItems.values()) {
            if (item.visible)
                visible++;
        }
        slider.menuEnabled = visible > 1 || this._manageItem !== null;
    }

    // Las preferencias corren en otro proceso y no ven Gvc: les pasamos la lista
    // de dispositivos por GSettings. Agrupamos escrituras para no hacer ruido.
    _rememberDevice(key, label) {
        if (!this._pendingKnown)
            this._pendingKnown = parseJson(this._settings.get_string('known-devices'));
        const known = this._pendingKnown;
        if (known[key]?.label === label)
            return;
        known[key] = {label, lastSeen: Math.floor(Date.now() / 1000)};

        if (this._saveId)
            return;
        this._saveId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 300, () => {
            this._saveId = 0;
            if (this._settings && this._pendingKnown)
                this._settings.set_string('known-devices', JSON.stringify(this._pendingKnown));
            return GLib.SOURCE_REMOVE;
        });
    }
}
