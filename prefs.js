import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

const POSITIONS = [
    {nick: 'bottom', label: 'Bottom'},
    {nick: 'left', label: 'Left'},
    {nick: 'right', label: 'Right'},
];

const AUTO_HIDE_MODES = [
    {nick: 'never', label: 'Always visible'},
    {nick: 'intelligent', label: 'Intelligent auto-hide'},
    {nick: 'always', label: 'Always auto-hide'},
];

function addEnumRow(group, settings, key, title, subtitle, options) {
    const model = new Gtk.StringList();
    for (const opt of options)
        model.append(opt.label);

    const row = new Adw.ComboRow({
        title,
        subtitle,
        model,
    });

    const syncFromSettings = () => {
        const current = settings.get_string(key);
        const idx = options.findIndex(o => o.nick === current);
        if (idx >= 0 && row.selected !== idx)
            row.selected = idx;
    };

    syncFromSettings();
    const handlerId = settings.connect(`changed::${key}`, syncFromSettings);
    row.connect('notify::selected', () => {
        const opt = options[row.selected];
        if (opt && settings.get_string(key) !== opt.nick)
            settings.set_string(key, opt.nick);
    });
    row.connect('destroy', () => settings.disconnect(handlerId));

    group.add(row);
    return row;
}

function addSpinRow(group, settings, key, title, subtitle, min, max, step, digits = 0) {
    const adjustment = new Gtk.Adjustment({
        lower: min,
        upper: max,
        step_increment: step,
        page_increment: step * 2,
    });

    const row = new Adw.SpinRow({
        title,
        subtitle,
        adjustment,
        digits,
    });

    settings.bind(key, row, 'value', Gio.SettingsBindFlags.DEFAULT);
    group.add(row);
    return row;
}

function addSwitchRow(group, settings, key, title, subtitle) {
    const row = new Adw.SwitchRow({
        title,
        subtitle,
    });
    settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
    group.add(row);
    return row;
}

export default class AuroraPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings('org.gnome.shell.extensions.aurora');
        window.set_default_size(560, 620);

        const page = new Adw.PreferencesPage({
            title: 'AURORA',
            icon_name: 'preferences-desktop-apps-symbolic',
        });
        window.add(page);

        // Appearance group
        const appearance = new Adw.PreferencesGroup({
            title: 'Appearance',
            description: 'Position, sizing, and floating container style.',
        });
        page.add(appearance);

        addEnumRow(
            appearance,
            settings,
            'dock-position',
            'Dock position',
            'Screen edge where AURORA is anchored.',
            POSITIONS
        );
        addSpinRow(
            appearance,
            settings,
            'dock-icon-size',
            'Icon size',
            'Base logical icon size in pixels (auto-fits when many apps are pinned).',
            24, 96, 2, 0
        );
        addSpinRow(
            appearance,
            settings,
            'dock-spacing',
            'Icon spacing',
            'Gap between adjacent icons in pixels.',
            0, 24, 1, 0
        );
        addSpinRow(
            appearance,
            settings,
            'dock-margin',
            'Edge margin',
            'Floating distance from the screen edge in pixels.',
            0, 32, 1, 0
        );
        addSpinRow(
            appearance,
            settings,
            'dock-opacity',
            'Background opacity',
            'Translucency of the dock surface.',
            0.2, 1.0, 0.02, 2
        );
        addSpinRow(
            appearance,
            settings,
            'dock-corner-radius',
            'Corner radius',
            'Rounded corner radius of the dock container in pixels.',
            0, 32, 1, 0
        );
        addSwitchRow(
            appearance,
            settings,
            'dock-shadow-enabled',
            'Soft drop shadow',
            'Display a neutral shadow beneath the floating dock.'
        );

        // Behavior group
        const behavior = new Adw.PreferencesGroup({
            title: 'Behavior',
            description: 'Hover magnification, auto-hide, and running indicators.',
        });
        page.add(behavior);

        const magSwitch = addSwitchRow(
            behavior,
            settings,
            'dock-magnification-enabled',
            'Hover magnification',
            'Smoothly magnify icons under the pointer.'
        );
        const magStrength = addSpinRow(
            behavior,
            settings,
            'dock-magnification-strength',
            'Magnification strength',
            'Peak scale multiplier applied to the hovered icon.',
            1.0, 2.0, 0.05, 2
        );
        magSwitch.bind_property(
            'active',
            magStrength,
            'sensitive',
            0
        );
        magStrength.sensitive = settings.get_boolean('dock-magnification-enabled');

        addEnumRow(
            behavior,
            settings,
            'dock-auto-hide',
            'Auto-hide',
            'Intelligent mode hides only when overlapped by a window.',
            AUTO_HIDE_MODES
        );
        addSwitchRow(
            behavior,
            settings,
            'dock-running-indicators',
            'Running indicators',
            'Show a subtle dot for running apps and highlight the focused app.'
        );

        // Controls group
        const controls = new Adw.PreferencesGroup({
            title: 'Controls',
            description: 'Optional utility shortcuts shown after the dock separator.',
        });
        page.add(controls);

        addSwitchRow(
            controls,
            settings,
            'dock-show-applications',
            'Show Applications button',
            'Open the GNOME Applications grid from the dock.'
        );
        addSwitchRow(
            controls,
            settings,
            'dock-show-trash',
            'Show Trash shortcut',
            'Shown only when GVFS Trash and a default file handler are available.'
        );
    }
}
