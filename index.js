/**
 * Model Favorites — SillyTavern extension.
 *
 * Adds "favorites" to every model dropdown in the API Connections panel:
 *  - "pin"  mode: favorite models are moved into a "★ Favorites" group at the top of the list;
 *  - "only" mode: every model except the favorites (and the currently selected one) is hidden;
 *  - "off"  mode: the list is left untouched.
 *
 * Nothing is ever removed from the <select>: options are only moved or hidden.
 * This matters because `/model` (used by Connection Profiles) validates the model
 * name against `select.options`, so profiles keep working with any model.
 */

const MODULE = 'model_favorites';
const MODES = /** @type {const} */ (['pin', 'only', 'off']);
const MARKER = 'stfav';

/** Model selects that should never be touched. */
const EXCLUDED_IDS = new Set([
    'horde_model', // multi-select
    'featherless_model', // hidden, Featherless uses its own grid UI
    'featherless_model_sort_order',
    'cc_sort_models',
]);

const DEFAULT_SETTINGS = Object.freeze({
    enabled: true,
    defaultMode: 'pin',
    showToolbar: true,
    /** @type {Record<string, string[]>} select id -> favorite model ids */
    favorites: {},
    /** @type {Record<string, string>} select id -> mode override */
    modes: {},
});

// ---------------------------------------------------------------------------
// i18n
// ---------------------------------------------------------------------------

const STRINGS = {
    en: {
        title: 'Model Favorites',
        favorites: '★ Favorites',
        enabled: 'Enabled',
        showToolbar: 'Show buttons under model lists',
        defaultMode: 'Default mode',
        mode_pin: 'Pin to top',
        mode_only: 'Favorites only',
        mode_off: 'Off',
        modeHint_pin: 'Favorites are shown at the top of the list',
        modeHint_only: 'Only favorites are shown in the list',
        modeHint_off: 'The list is not changed',
        starAdd: 'Add the selected model to favorites',
        starRemove: 'Remove the selected model from favorites',
        manage: 'Manage favorites',
        lists: 'Lists with favorites',
        none: 'No favorites yet. Select a model and click ☆ under the list, or open the manager.',
        clear: 'Clear',
        clearConfirm: 'Remove all favorites from this list?',
        search: 'Search models...',
        showOnlyFav: 'Only favorites',
        unavailable: 'not in the current list',
        noModels: 'The list is empty. Connect to the API first.',
        added: 'Added to favorites',
        removed: 'Removed from favorites',
        noModel: 'No model selected',
        close: 'Close',
        count: 'favorites',
        modeFor: 'Mode for this list',
        useDefault: 'Default',
    },
    ru: {
        title: 'Избранные модели',
        favorites: '★ Избранное',
        enabled: 'Включено',
        showToolbar: 'Показывать кнопки под списками моделей',
        defaultMode: 'Режим по умолчанию',
        mode_pin: 'Закрепить сверху',
        mode_only: 'Только избранные',
        mode_off: 'Выключено',
        modeHint_pin: 'Избранные модели показываются в начале списка',
        modeHint_only: 'В списке показываются только избранные модели',
        modeHint_off: 'Список не изменяется',
        starAdd: 'Добавить выбранную модель в избранное',
        starRemove: 'Убрать выбранную модель из избранного',
        manage: 'Управление избранным',
        lists: 'Списки с избранным',
        none: 'Избранного пока нет. Выберите модель и нажмите ☆ под списком или откройте менеджер.',
        clear: 'Очистить',
        clearConfirm: 'Убрать всё избранное из этого списка?',
        search: 'Поиск моделей...',
        showOnlyFav: 'Только избранные',
        unavailable: 'нет в текущем списке',
        noModels: 'Список пуст. Сначала подключитесь к API.',
        added: 'Добавлено в избранное',
        removed: 'Убрано из избранного',
        noModel: 'Модель не выбрана',
        close: 'Закрыть',
        count: 'избр.',
        modeFor: 'Режим для этого списка',
        useDefault: 'По умолчанию',
    },
};

function getLang() {
    let lang = '';
    try {
        lang = localStorage.getItem('language') || '';
    } catch { /* ignore */ }
    if (!lang) lang = navigator.language || 'en';
    return lang.toLowerCase().startsWith('ru') ? 'ru' : 'en';
}

const LANG = getLang();

/** @param {keyof typeof STRINGS.en} key */
function t(key) {
    return STRINGS[LANG][key] ?? STRINGS.en[key] ?? key;
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

function ctx() {
    return SillyTavern.getContext();
}

function settings() {
    const all = ctx().extensionSettings;
    if (!all[MODULE] || typeof all[MODULE] !== 'object') {
        all[MODULE] = structuredClone(DEFAULT_SETTINGS);
    }
    const s = all[MODULE];
    for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
        if (s[key] === undefined) s[key] = structuredClone(value);
    }
    if (!MODES.includes(s.defaultMode)) s.defaultMode = DEFAULT_SETTINGS.defaultMode;
    return s;
}

function save() {
    ctx().saveSettingsDebounced();
}

/** @param {string} id */
function getFavorites(id) {
    const list = settings().favorites[id];
    return Array.isArray(list) ? list : [];
}

/** @param {string} id @param {string[]} list */
function setFavorites(id, list) {
    const s = settings();
    const unique = [...new Set(list.filter(Boolean))];
    if (unique.length) s.favorites[id] = unique;
    else delete s.favorites[id];
    save();
}

/** @param {string} id @param {string} model */
function isFavorite(id, model) {
    return !!model && getFavorites(id).includes(model);
}

/** @param {string} id @param {string} model @param {boolean} [force] */
function toggleFavorite(id, model, force) {
    const list = getFavorites(id);
    const has = list.includes(model);
    const want = force ?? !has;
    if (want === has) return has;
    setFavorites(id, want ? [...list, model] : list.filter(x => x !== model));
    return want;
}

/** @param {string} id @returns {'pin'|'only'|'off'} */
function getMode(id) {
    const s = settings();
    const mode = s.modes[id];
    return MODES.includes(mode) ? mode : s.defaultMode;
}

/** @param {string} id @param {string|null} mode null = use default */
function setMode(id, mode) {
    const s = settings();
    if (mode && MODES.includes(mode)) s.modes[id] = mode;
    else delete s.modes[id];
    save();
}

// ---------------------------------------------------------------------------
// Select handling
// ---------------------------------------------------------------------------

/**
 * @typedef {object} Managed
 * @property {HTMLSelectElement} select
 * @property {MutationObserver} observer
 * @property {HTMLElement|null} toolbar
 * @property {boolean} applying
 */

/** @type {Map<string, Managed>} */
const managed = new Map();

/** Where each moved option originally lived. @type {WeakMap<HTMLOptionElement, Comment>} */
const markers = new WeakMap();

/** @param {Element} el */
function isModelSelect(el) {
    if (!(el instanceof HTMLSelectElement)) return false;
    if (!el.id || EXCLUDED_IDS.has(el.id) || el.multiple) return false;
    if (/sort|provider|quantization/i.test(el.id)) return false;
    return /model/i.test(el.id);
}

/** Human readable name of the list, taken from the nearest heading. @param {HTMLSelectElement} select */
function getSelectLabel(select) {
    let el = select;
    for (let depth = 0; depth < 4 && el; depth++) {
        let sib = el.previousElementSibling;
        while (sib) {
            if (/^H[1-6]$/.test(sib.tagName)) {
                const text = sib.textContent?.trim().replace(/\s+/g, ' ');
                if (text) return text;
            }
            sib = sib.previousElementSibling;
        }
        el = el.parentElement;
    }
    return select.id;
}

/** @param {HTMLSelectElement} select */
function getOurGroup(select) {
    return /** @type {HTMLOptGroupElement|null} */ (select.querySelector(':scope > optgroup[data-stfav-group]'));
}

/** Put everything back the way SillyTavern rendered it. @param {HTMLSelectElement} select */
function restore(select) {
    const group = getOurGroup(select);
    if (group) {
        for (const option of /** @type {HTMLOptionElement[]} */ (Array.from(group.children))) {
            const marker = markers.get(option);
            if (marker && marker.parentNode && select.contains(marker)) {
                marker.replaceWith(option);
            } else {
                select.appendChild(option);
            }
            markers.delete(option);
        }
        group.remove();
    }

    // Leftover markers (e.g. the option was removed by SillyTavern meanwhile).
    const walker = document.createTreeWalker(select, NodeFilter.SHOW_COMMENT);
    const stale = [];
    while (walker.nextNode()) {
        if (walker.currentNode.nodeValue === MARKER) stale.push(walker.currentNode);
    }
    stale.forEach(node => node.parentNode?.removeChild(node));

    for (const el of select.querySelectorAll('[data-stfav-hidden]')) {
        /** @type {HTMLElement} */ (el).hidden = false;
        el.removeAttribute('data-stfav-hidden');
    }
}

/** @param {HTMLElement} el */
function hide(el) {
    if (el.hidden) return; // hidden by someone else, leave it alone
    el.hidden = true;
    el.setAttribute('data-stfav-hidden', '');
}

/** @param {Managed} entry */
function apply(entry) {
    const { select, observer } = entry;
    entry.applying = true;
    try {
        const value = select.value;
        restore(select);

        const s = settings();
        const favorites = new Set(getFavorites(select.id));
        const mode = getMode(select.id);

        if (s.enabled && favorites.size && mode !== 'off') {
            /** @type {HTMLOptionElement[]} */
            const favOptions = [];
            const seen = new Set();
            for (const option of Array.from(select.options)) {
                if (option.value && favorites.has(option.value) && !seen.has(option.value)) {
                    seen.add(option.value);
                    favOptions.push(option);
                }
            }

            if (mode === 'pin' && favOptions.length) {
                const group = document.createElement('optgroup');
                group.label = t('favorites');
                group.setAttribute('data-stfav-group', '');
                for (const option of favOptions) {
                    const marker = document.createComment(MARKER);
                    option.before(marker);
                    markers.set(option, marker);
                    group.appendChild(option);
                }
                // Keep leading placeholder options ("-- Connect to the API --") first, select2 needs them there.
                let anchor = select.firstElementChild;
                while (anchor instanceof HTMLOptionElement && !anchor.value) anchor = anchor.nextElementSibling;
                select.insertBefore(group, anchor);

                // Don't leave empty group headers behind.
                for (const other of select.querySelectorAll('optgroup:not([data-stfav-group])')) {
                    if (!other.querySelector('option')) hide(/** @type {HTMLElement} */ (other));
                }
            }

            if (mode === 'only' && favOptions.length) {
                for (const option of Array.from(select.options)) {
                    if (!option.value) continue;
                    if (favorites.has(option.value) || option.value === value) continue;
                    hide(option);
                }
                for (const group of select.querySelectorAll('optgroup')) {
                    const visible = Array.from(group.children).some(o => !(/** @type {HTMLElement} */ (o).hidden));
                    if (!visible) hide(/** @type {HTMLElement} */ (group));
                }
            }
        }

        if (value && select.value !== value) {
            select.value = value;
        }
        patchSelect2(select);
    } catch (error) {
        console.error(`[${MODULE}] Failed to apply favorites to #${select.id}`, error);
    } finally {
        observer.takeRecords(); // ignore our own DOM changes
        entry.applying = false;
    }
    updateToolbar(entry);
}

function applyAll() {
    for (const entry of managed.values()) apply(entry);
}

/** @param {string} id */
function applyById(id) {
    const entry = managed.get(id);
    if (entry) apply(entry);
}

/**
 * select2 ignores the `hidden` attribute of options, so wrap its matcher
 * to drop options we've hidden. Patched lazily because select2 may be
 * (re)initialized after us.
 * @param {HTMLSelectElement} select
 */
function patchSelect2(select) {
    const instance = $(select).data('select2');
    const opts = instance?.options?.options;
    if (!instance || !opts || instance.__stfavPatched) return;
    const original = typeof opts.matcher === 'function' ? opts.matcher : (/** @type {any} */ params, /** @type {any} */ data) => data;

    opts.matcher = function (/** @type {any} */ params, /** @type {any} */ data) {
        if (data?.element?.hidden) return null;
        if (Array.isArray(data?.children) && data.children.some((/** @type {any} */ c) => c?.element?.hidden)) {
            const children = data.children.filter((/** @type {any} */ c) => !c?.element?.hidden);
            if (!children.length) return null;
            data = { ...data, children };
        }
        return original.call(this, params, data);
    };
    instance.__stfavPatched = true;
}

// ---------------------------------------------------------------------------
// Toolbar under every model select
// ---------------------------------------------------------------------------

const MODE_ICONS = { pin: 'fa-thumbtack', only: 'fa-filter', off: 'fa-power-off' };

/** @param {Managed} entry */
function createToolbar(entry) {
    const { select } = entry;
    const toolbar = document.createElement('div');
    toolbar.className = 'stfav-toolbar';
    toolbar.dataset.for = select.id;
    toolbar.innerHTML = `
        <div class="stfav-btn stfav-star menu_button" tabindex="0" role="button"><i class="fa-regular fa-star"></i></div>
        <div class="stfav-btn stfav-mode menu_button" tabindex="0" role="button"><i class="fa-solid"></i><span class="stfav-mode-label"></span></div>
        <div class="stfav-btn stfav-manage menu_button" tabindex="0" role="button" title="${t('manage')}"><i class="fa-solid fa-list-check"></i><span class="stfav-count"></span></div>
    `;

    const onActivate = (/** @type {Element} */ el, /** @type {() => void} */ fn) => {
        el.addEventListener('click', fn);
        el.addEventListener('keydown', e => {
            if (/** @type {KeyboardEvent} */ (e).key === 'Enter' || /** @type {KeyboardEvent} */ (e).key === ' ') {
                e.preventDefault();
                fn();
            }
        });
    };

    onActivate(toolbar.querySelector('.stfav-star'), () => {
        const model = select.value;
        if (!model) {
            toastr.info(t('noModel'));
            return;
        }
        const now = toggleFavorite(select.id, model);
        toastr.success(`${now ? t('added') : t('removed')}: ${model}`, '', { timeOut: 1500 });
        apply(entry);
        renderSettingsList();
    });

    onActivate(toolbar.querySelector('.stfav-mode'), () => {
        const current = getMode(select.id);
        const next = MODES[(MODES.indexOf(current) + 1) % MODES.length];
        setMode(select.id, next === settings().defaultMode ? null : next);
        apply(entry);
        renderSettingsList();
    });

    onActivate(toolbar.querySelector('.stfav-manage'), () => openManager(select.id));

    return toolbar;
}

/** @param {Managed} entry */
function placeToolbar(entry) {
    const { select } = entry;
    if (!settings().showToolbar) {
        entry.toolbar?.remove();
        return;
    }
    if (!entry.toolbar) entry.toolbar = createToolbar(entry);

    // In a flex row the toolbar goes below the row, otherwise right below the select (or its select2 widget).
    const parent = select.parentElement;
    let anchor = /** @type {Element} */ (select);
    if (parent?.classList.contains('flex-container')) {
        anchor = parent;
    } else if (select.nextElementSibling?.classList.contains('select2-container')) {
        anchor = select.nextElementSibling;
    }
    if (anchor.nextElementSibling !== entry.toolbar) anchor.after(entry.toolbar);
}

/** @param {Managed} entry */
function updateToolbar(entry) {
    const { select, toolbar } = entry;
    if (!toolbar) return;
    const s = settings();
    toolbar.classList.toggle('stfav-disabled', !s.enabled);

    const fav = isFavorite(select.id, select.value);
    const star = toolbar.querySelector('.stfav-star');
    star.classList.toggle('stfav-active', fav);
    star.querySelector('i').className = fav ? 'fa-solid fa-star' : 'fa-regular fa-star';
    star.setAttribute('title', fav ? t('starRemove') : t('starAdd'));

    const mode = getMode(select.id);
    const modeBtn = toolbar.querySelector('.stfav-mode');
    modeBtn.querySelector('i').className = `fa-solid ${MODE_ICONS[mode]}`;
    modeBtn.querySelector('.stfav-mode-label').textContent = t(`mode_${mode}`);
    modeBtn.setAttribute('title', `${t('modeFor')}: ${t(`modeHint_${mode}`)}`);
    modeBtn.classList.toggle('stfav-mode-custom', !!s.modes[select.id]);

    const count = getFavorites(select.id).length;
    toolbar.querySelector('.stfav-count').textContent = count ? String(count) : '';
}

/** @param {HTMLSelectElement} select */
function manage(select) {
    if (managed.has(select.id)) return;

    /** @type {Managed} */
    const entry = { select, observer: /** @type {any} */ (null), toolbar: null, applying: false };
    entry.observer = new MutationObserver(() => {
        if (entry.applying) return;
        apply(entry); // SillyTavern re-rendered the list
    });
    entry.observer.observe(select, { childList: true, subtree: true });
    managed.set(select.id, entry);

    $(select)
        // In "only" mode the previously selected non-favorite should disappear after switching.
        .on('change', () => apply(entry))
        .on('select2:opening', () => patchSelect2(select));

    placeToolbar(entry);
    apply(entry);
}

function scan() {
    const root = document.getElementById('rm_api_block') ?? document.body;
    for (const el of root.querySelectorAll('select')) {
        if (isModelSelect(el)) manage(/** @type {HTMLSelectElement} */ (el));
    }
    // select2 might have been initialized after the toolbar was placed
    for (const entry of managed.values()) placeToolbar(entry);
}

// ---------------------------------------------------------------------------
// Manager popup
// ---------------------------------------------------------------------------

/** @param {string} text */
function escapeHtml(text) {
    return String(text).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' })[c]);
}

/** @param {string} id */
async function openManager(id) {
    const entry = managed.get(id);
    const select = entry?.select ?? /** @type {HTMLSelectElement|null} */ (document.getElementById(id));

    /** @type {{value: string, text: string}[]} */
    const models = [];
    const seen = new Set();
    for (const option of Array.from(select?.options ?? [])) {
        if (!option.value || seen.has(option.value)) continue;
        seen.add(option.value);
        models.push({ value: option.value, text: option.textContent?.trim() || option.value });
    }
    // Favorites that aren't in the current list (not connected, model removed by provider...)
    for (const value of getFavorites(id)) {
        if (!seen.has(value)) models.push({ value, text: value, missing: true });
    }

    const root = document.createElement('div');
    root.className = 'stfav-manager';
    root.innerHTML = `
        <h3>${escapeHtml(t('manage'))}: ${escapeHtml(select ? getSelectLabel(select) : id)}</h3>
        <div class="stfav-manager-controls">
            <input type="search" class="text_pole stfav-search" placeholder="${escapeHtml(t('search'))}">
            <label class="checkbox_label"><input type="checkbox" class="stfav-only-fav"> <span>${escapeHtml(t('showOnlyFav'))}</span></label>
            <select class="text_pole stfav-manager-mode">
                <option value="">${escapeHtml(t('useDefault'))} (${escapeHtml(t(`mode_${settings().defaultMode}`))})</option>
                ${MODES.map(m => `<option value="${m}">${escapeHtml(t(`mode_${m}`))}</option>`).join('')}
            </select>
        </div>
        <div class="stfav-manager-list"></div>
    `;

    const list = /** @type {HTMLElement} */ (root.querySelector('.stfav-manager-list'));
    const search = /** @type {HTMLInputElement} */ (root.querySelector('.stfav-search'));
    const onlyFav = /** @type {HTMLInputElement} */ (root.querySelector('.stfav-only-fav'));
    const modeSelect = /** @type {HTMLSelectElement} */ (root.querySelector('.stfav-manager-mode'));
    modeSelect.value = settings().modes[id] ?? '';

    const render = () => {
        const term = search.value.trim().toLowerCase();
        const favs = new Set(getFavorites(id));
        const rows = models
            .filter(m => !onlyFav.checked || favs.has(m.value))
            .filter(m => !term || m.value.toLowerCase().includes(term) || m.text.toLowerCase().includes(term))
            // favorites first, then the original order
            .sort((a, b) => Number(favs.has(b.value)) - Number(favs.has(a.value)));

        if (!models.length) {
            list.innerHTML = `<div class="stfav-empty">${escapeHtml(t('noModels'))}</div>`;
            return;
        }

        list.innerHTML = rows.map(m => {
            const fav = favs.has(m.value);
            const sub = m.text !== m.value ? `<small class="stfav-model-id">${escapeHtml(m.value)}</small>` : '';
            const missing = m.missing ? `<small class="stfav-missing">${escapeHtml(t('unavailable'))}</small>` : '';
            return `
                <div class="stfav-row${fav ? ' stfav-row-fav' : ''}" data-value="${escapeHtml(m.value)}" tabindex="0" role="button">
                    <i class="${fav ? 'fa-solid' : 'fa-regular'} fa-star"></i>
                    <div class="stfav-row-text"><span>${escapeHtml(m.text)}</span>${sub}${missing}</div>
                </div>`;
        }).join('');
    };

    const toggleRow = (/** @type {HTMLElement|null} */ row) => {
        if (!row) return;
        toggleFavorite(id, row.dataset.value);
        render();
        applyById(id);
        renderSettingsList();
    };

    list.addEventListener('click', e => toggleRow(/** @type {HTMLElement} */ (e.target).closest('.stfav-row')));
    list.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            toggleRow(/** @type {HTMLElement} */ (e.target).closest('.stfav-row'));
        }
    });
    search.addEventListener('input', render);
    onlyFav.addEventListener('change', render);
    modeSelect.addEventListener('change', () => {
        setMode(id, modeSelect.value || null);
        applyById(id);
        renderSettingsList();
    });

    render();
    const { callGenericPopup, POPUP_TYPE } = ctx();
    await callGenericPopup(root, POPUP_TYPE.TEXT, '', {
        wide: true,
        allowVerticalScrolling: true,
        leftAlign: true,
        okButton: t('close'),
    });
}

// ---------------------------------------------------------------------------
// Extension settings panel
// ---------------------------------------------------------------------------

function renderSettingsList() {
    const container = document.getElementById('stfav_lists');
    if (!container) return;
    const s = settings();
    const ids = Object.keys(s.favorites).filter(id => getFavorites(id).length);

    if (!ids.length) {
        container.innerHTML = `<small class="stfav-empty">${escapeHtml(t('none'))}</small>`;
        return;
    }

    container.innerHTML = ids.map(id => {
        const select = /** @type {HTMLSelectElement|null} */ (document.getElementById(id));
        const label = select ? getSelectLabel(select) : id;
        const favs = getFavorites(id);
        const mode = getMode(id);
        return `
            <div class="stfav-list-item" data-id="${escapeHtml(id)}">
                <div class="stfav-list-head">
                    <b>${escapeHtml(label)}</b>
                    <small title="${escapeHtml(t(`modeHint_${mode}`))}"><i class="fa-solid ${MODE_ICONS[mode]}"></i> ${escapeHtml(t(`mode_${mode}`))}</small>
                    <div class="stfav-list-actions">
                        <div class="menu_button menu_button_icon stfav-open" title="${escapeHtml(t('manage'))}"><i class="fa-solid fa-list-check"></i></div>
                        <div class="menu_button menu_button_icon stfav-clear redWarningBG" title="${escapeHtml(t('clear'))}"><i class="fa-solid fa-trash-can"></i></div>
                    </div>
                </div>
                <div class="stfav-chips">${favs.map(f => `<span class="stfav-chip">${escapeHtml(f)}</span>`).join('')}</div>
            </div>`;
    }).join('');
}

function addSettingsPanel() {
    const s = settings();
    const html = `
    <div id="stfav_settings" class="stfav-settings">
        <div class="inline-drawer">
            <div class="inline-drawer-toggle inline-drawer-header">
                <b>${escapeHtml(t('title'))}</b>
                <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
            </div>
            <div class="inline-drawer-content">
                <label class="checkbox_label"><input type="checkbox" id="stfav_enabled"> <span>${escapeHtml(t('enabled'))}</span></label>
                <label class="checkbox_label"><input type="checkbox" id="stfav_toolbar"> <span>${escapeHtml(t('showToolbar'))}</span></label>
                <label for="stfav_default_mode">${escapeHtml(t('defaultMode'))}</label>
                <select id="stfav_default_mode" class="text_pole">
                    ${MODES.map(m => `<option value="${m}">${escapeHtml(t(`mode_${m}`))} — ${escapeHtml(t(`modeHint_${m}`))}</option>`).join('')}
                </select>
                <hr class="sysHR">
                <b>${escapeHtml(t('lists'))}</b>
                <div id="stfav_lists"></div>
            </div>
        </div>
    </div>`;

    const target = document.getElementById('extensions_settings2') ?? document.getElementById('extensions_settings');
    if (!target) return;
    target.insertAdjacentHTML('beforeend', html);

    $('#stfav_enabled').prop('checked', s.enabled).on('change', function () {
        settings().enabled = !!$(this).prop('checked');
        save();
        applyAll();
    });
    $('#stfav_toolbar').prop('checked', s.showToolbar).on('change', function () {
        settings().showToolbar = !!$(this).prop('checked');
        save();
        for (const entry of managed.values()) {
            placeToolbar(entry);
            updateToolbar(entry);
        }
    });
    $('#stfav_default_mode').val(s.defaultMode).on('change', function () {
        settings().defaultMode = String($(this).val());
        save();
        applyAll();
        renderSettingsList();
    });

    $('#stfav_lists')
        .on('click', '.stfav-open', function () {
            openManager($(this).closest('.stfav-list-item').data('id'));
        })
        .on('click', '.stfav-clear', async function () {
            const id = String($(this).closest('.stfav-list-item').data('id'));
            const { Popup } = ctx();
            const ok = await Popup.show.confirm(t('clearConfirm'), id);
            if (!ok) return;
            setFavorites(id, []);
            applyById(id);
            renderSettingsList();
        });

    renderSettingsList();
}

// ---------------------------------------------------------------------------
// Init
// ---------------------------------------------------------------------------

function init() {
    settings();
    addSettingsPanel();
    scan();

    const { eventSource, eventTypes } = ctx();
    // Re-place toolbars after select2 initializations / API switches.
    const rescan = () => setTimeout(scan, 0);
    for (const name of ['MAIN_API_CHANGED', 'CHATCOMPLETION_SOURCE_CHANGED', 'SETTINGS_LOADED', 'ONLINE_STATUS_CHANGED']) {
        if (eventTypes[name]) eventSource.on(eventTypes[name], rescan);
    }
}

jQuery(() => {
    const { eventSource, eventTypes } = ctx();
    // APP_READY is auto-fired for late subscribers, so this works even if we load after it.
    eventSource.once(eventTypes.APP_READY, () => {
        try {
            init();
        } catch (error) {
            console.error(`[${MODULE}] init failed`, error);
        }
    });
});
