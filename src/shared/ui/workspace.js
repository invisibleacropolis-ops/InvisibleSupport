import { DOCKS, MIN_WIDTH, fit, resolve, restore, update } from './workspace-layout.js';

const STORAGE_KEY = 'invisibleSupport.workspace.v1';
const DESKTOP = '(min-width: 961px)';
const PRESET_HEIGHTS = [22, 26, 19, 24, 32, 30, 30];
const DIRECTIONS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
const DOCK_LABELS = ['Free placement', 'Dock left', 'Dock right', 'Dock full width'];

export function init() {
    const grid = document.querySelector('.portal__grid');
    const toolbar = document.querySelector('[data-workspace-toolbar]');
    if (!grid || !toolbar) return;
    const status = toolbar.querySelector('[data-workspace-status]');
    const desktop = matchMedia(DESKTOP);
    const cell = parseFloat(getComputedStyle(grid).getPropertyValue('--workspace-cell')) || 24;
    const groups = [...grid.children].map(group => group.matches('article.u-card')
        ? [group] : [...group.querySelectorAll(':scope > article.u-card')]);
    const panels = new Map();
    let saved;
    try { saved = JSON.parse(localStorage.getItem(STORAGE_KEY)); } catch { /* optional persistence */ }
    let columns = 0, layout = [], gesture = null, animation = 0;

    function preset() {
        let y = 0;
        return groups.flatMap((group, row) => {
            const h = PRESET_HEIGHTS[row] ?? 24;
            const split = group[0]?.parentElement.style.getPropertyValue('--split-left');
            const left = Math.max(MIN_WIDTH, Math.round((columns - 1) * (parseFloat(split || '50') / 100)));
            const rects = group.map((card, i) => ({
                id: card.dataset.workspacePanel, y, h, dock: 'free',
                x: i ? left + 1 : 0,
                w: group.length === 1 ? columns : i ? columns - left - 1 : left,
            }));
            y += h + 1;
            return rects;
        });
    }

    function render(rects) {
        let bottom = 0;
        for (const rect of rects) {
            const panel = panels.get(rect.id);
            const collapsed = panel.card.classList.contains('is-collapsed');
            const height = collapsed ? Math.min(5, rect.h) : rect.h;
            panel.card.style.setProperty('--panel-x', `${rect.x * cell}px`);
            panel.card.style.setProperty('--panel-y', `${rect.y * cell}px`);
            panel.card.style.setProperty('--panel-w', `${rect.w * cell}px`);
            panel.card.style.setProperty('--panel-h', `${height * cell}px`);
            panel.dock.value = rect.dock;
            bottom = Math.max(bottom, rect.y + height);
        }
        grid.style.setProperty('--workspace-height', `${(bottom + 2) * cell}px`);
    }

    function commit(rects, id) {
        layout = rects;
        saved = { columns, rects: layout };
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(saved)); } catch { /* still usable */ }
        render(layout);
        const rect = layout.find(r => r.id === id);
        if (rect) status.textContent = `${panels.get(id).title}: column ${rect.x + 1}, row ${rect.y + 1}, ${rect.w} by ${rect.h} cells.`;
    }

    function patchFor(rect, type, dx, dy) {
        return type === 'move' ? { x: rect.x + dx, y: rect.y + dy, dock: 'free' }
            : { w: Math.min(columns - rect.x, rect.w + dx), h: rect.h + dy, dock: 'free' };
    }

    function previewGesture() {
        if (!gesture) return;
        const { x, y, startX, startY, rect, type } = gesture;
        const gridTop = grid.getBoundingClientRect().top;
        const dx = Math.round((x - startX) / cell);
        const dy = Math.round((y - gridTop - startY) / cell);
        const key = `${dx},${dy}`;
        if (gesture.last === key) return;
        gesture.last = key;
        gesture.preview = dx || dy ? update(layout, rect.id, patchFor(rect, type, dx, dy), columns) : layout;
        render(gesture.preview);
    }

    function scrollWhileDragging() {
        if (!gesture) return;
        if (gesture.started) {
            const { y, firstY } = gesture;
            const edge = 64;
            if (y < edge && y < firstY) window.scrollBy(0, -Math.ceil((edge - Math.max(0, y)) / 4));
            else if (y > innerHeight - edge && y > firstY) window.scrollBy(0, Math.ceil((Math.min(innerHeight, y) - innerHeight + edge) / 4));
            previewGesture();
        }
        animation = requestAnimationFrame(scrollWhileDragging);
    }

    function endGesture(save) {
        if (!gesture) return;
        const { rect, pointer, control, preview } = gesture;
        gesture = null;
        cancelAnimationFrame(animation);
        if (control.hasPointerCapture(pointer)) control.releasePointerCapture(pointer);
        panels.get(rect.id).card.classList.remove('is-adjusting');
        grid.classList.remove('is-adjusting');
        if (save && preview !== layout) commit(preview, rect.id);
        else render(layout);
    }

    function bindHandle(control, id, type) {
        control.addEventListener('keydown', event => {
            if (!columns || !DIRECTIONS[event.key] || gesture) return;
            event.preventDefault();
            const step = event.shiftKey ? 4 : 1;
            const [dx, dy] = DIRECTIONS[event.key];
            const rect = layout.find(r => r.id === id);
            commit(update(layout, id, patchFor(rect, type, dx * step, dy * step), columns), id);
            control.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        });
        control.addEventListener('pointerdown', event => {
            if (!columns || gesture || event.button !== 0 || !event.isPrimary) return;
            const rect = layout.find(r => r.id === id);
            control.setPointerCapture(event.pointerId);
            gesture = { control, rect, type, pointer: event.pointerId, preview: layout, last: '0,0',
                startX: event.clientX, startY: event.clientY - grid.getBoundingClientRect().top,
                x: event.clientX, y: event.clientY, firstY: event.clientY, started: false };
            panels.get(id).card.classList.add('is-adjusting');
            grid.classList.add('is-adjusting');
            animation = requestAnimationFrame(scrollWhileDragging);
        });
        function move(event) {
            if (gesture?.pointer !== event.pointerId) return;
            gesture.x = event.clientX;
            gesture.y = event.clientY;
            gesture.started ||= Math.hypot(gesture.x - gesture.startX, gesture.y - gesture.firstY) >= 3;
            if (gesture.started) previewGesture();
        }
        control.addEventListener('pointermove', move);
        control.addEventListener('pointerup', event => {
            if (gesture?.pointer !== event.pointerId) return;
            move(event);
            endGesture(true);
        });
        for (const name of ['pointercancel', 'lostpointercapture']) {
            control.addEventListener(name, event => { if (gesture?.pointer === event.pointerId) endGesture(false); });
        }
    }

    for (const card of groups.flat()) {
        const id = card.getAttribute('aria-labelledby');
        const header = card.querySelector('.u-card__header');
        const title = document.getElementById(id).textContent;
        card.dataset.workspacePanel = id;
        const content = document.createElement('div');
        content.className = 'workspace-content';
        for (const child of [...card.children]) if (child !== header) content.append(child);
        card.append(content);

        const controls = document.createElement('div');
        controls.className = 'workspace-panel-controls';
        const move = document.createElement('button');
        move.type = 'button'; move.className = 'workspace-move'; move.textContent = '✥ Move';
        move.setAttribute('aria-label', `Move ${title}`);
        move.title = 'Drag or use arrow keys to move';
        const dock = document.createElement('select');
        dock.setAttribute('aria-label', `Dock ${title}`);
        dock.replaceChildren(...DOCKS.map((value, i) => new Option(DOCK_LABELS[i], value)));
        dock.addEventListener('change', () => { if (columns) commit(update(layout, id, { dock: dock.value }, columns), id); });
        controls.append(move, dock);
        header.append(controls);
        const resize = document.createElement('button');
        resize.type = 'button'; resize.className = 'workspace-resize'; resize.textContent = '◢';
        resize.setAttribute('aria-label', `Resize ${title}`);
        resize.title = 'Drag or use arrow keys to resize';
        card.append(resize);
        panels.set(id, { card, dock, title });
        bindHandle(move, id, 'move');
        bindHandle(resize, id, 'resize');
        card.querySelector('[data-panel-toggle]')?.addEventListener('click', () => {
            if (columns) render(layout);
        });
    }

    function onViewport() {
        const width = Math.floor(grid.clientWidth / cell);
        const next = desktop.matches && width >= MIN_WIDTH * 2 + 1 ? width : 0;
        if (next === columns) return;
        endGesture(false);
        columns = next;
        grid.classList.toggle('is-workspace', Boolean(columns));
        toolbar.hidden = !columns;
        if (columns) {
            layout = restore(saved, [...panels.keys()], columns) || resolve(preset().map(rect => fit(rect, columns)));
            render(layout);
        }
    }

    toolbar.querySelector('[data-workspace-reset]').addEventListener('click', () => {
        if (!columns) return;
        endGesture(false);
        saved = null;
        try { localStorage.removeItem(STORAGE_KEY); } catch { /* optional persistence */ }
        layout = resolve(preset().map(rect => fit(rect, columns)));
        render(layout);
        status.textContent = 'Default panel layout restored.';
    });
    document.addEventListener('keydown', event => {
        if (gesture && event.key === 'Escape') { event.preventDefault(); endGesture(false); }
    });
    new ResizeObserver(onViewport).observe(grid);
    desktop.addEventListener('change', onViewport);
    onViewport();
}
