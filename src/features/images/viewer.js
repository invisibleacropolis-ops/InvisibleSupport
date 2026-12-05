/**
 * @fileoverview Image viewer component for displaying images with zoom and EXIF.
 * Supports zoom controls, fit modes, and EXIF metadata display.
 */

import * as Utils from '../../shared/utils.js';
import * as ImageStore from './store.js';
import { canPublishImage } from '../../shared/services/supabase-storage.js';

let initialized = false;
let canvas = null;
let preview = null;
let emptyState = null;
let controls = null;
let fitButtons = [];
let zoomSlider = null;
let meta = null;
let nameEl = null;
let filenameEl = null;
let dimensionsEl = null;
let sizeEl = null;
let typeEl = null;
let altEl = null;
let takenEl = null;
let linkInput = null;
let openLink = null;
let sharing, copyButton, publishButton, linkRow, linkLabel, linkInfo, linkStatus;
const pending = new Set();
let exifContainer = null;
let exifList = null;

let currentId = null;
let currentFit = 'contain';
let zoom = 100;
let currentOrientation = 1;

function focusCanvas() { if (canvas) { canvas.setAttribute('tabindex', '-1'); canvas.focus({ preventScroll: true }); } }
function emitSelectionChange() { document.dispatchEvent(new CustomEvent('imageviewerchange', { detail: { id: currentId } })); }

function resolveOrientationTransform(value) {
    switch (value) {
        case 2: return 'scaleX(-1)';
        case 3: return 'rotate(180deg)';
        case 4: return 'scaleY(-1)';
        case 5: return 'rotate(90deg) scaleX(-1)';
        case 6: return 'rotate(90deg)';
        case 7: return 'rotate(-90deg) scaleX(-1)';
        case 8: return 'rotate(-90deg)';
        default: return '';
    }
}

function applyTransform() {
    if (!preview) return;
    const scale = zoom / 100;
    const orient = resolveOrientationTransform(currentOrientation);
    preview.style.transform = orient ? `${orient} scale(${scale})` : `scale(${scale})`;
}

function setZoom(value) {
    const clamped = Math.max(25, Math.min(200, Number(value) || 100));
    zoom = clamped;
    if (zoomSlider && zoomSlider.value !== String(clamped)) zoomSlider.value = String(clamped);
    applyTransform();
}

function setFit(nextFit) {
    currentFit = nextFit;
    if (canvas) canvas.dataset.fit = nextFit;
    fitButtons.forEach(b => b.classList.toggle('is-active', b.dataset.imageFit === nextFit));
    applyTransform();
}

function clearMeta() {
    [nameEl, filenameEl, dimensionsEl, sizeEl, typeEl, altEl, takenEl].forEach(el => { if (el) el.textContent = '—'; });
    renderLinks(null);
    if (exifList) exifList.textContent = '';
    if (exifContainer) exifContainer.hidden = true;
}

function renderExif(exif) {
    if (!exifList || !exifContainer) return;
    exifList.textContent = '';
    if (!exif || Object.keys(exif).length === 0) { exifContainer.hidden = true; return; }

    const fields = [
        ['Camera', [exif.make, exif.model].filter(Boolean).join(' ')],
        ['Lens', exif.lensModel],
        ['Aperture', exif.fNumber ? `f/${exif.fNumber}` : null],
        ['Shutter', exif.exposureTime ? `${exif.exposureTime}s` : null],
        ['ISO', exif.iso],
        ['Focal Length', exif.focalLength ? `${exif.focalLength}mm` : null],
        ['Focal Length (35mm)', exif.focalLength35mm ? `${exif.focalLength35mm}mm` : null],
        ['Software', exif.software],
    ];

    let hasAny = false;
    fields.forEach(([label, value]) => {
        if (!value) return;
        hasAny = true;
        const dt = document.createElement('dt'); dt.textContent = label;
        const dd = document.createElement('dd'); dd.textContent = String(value);
        exifList.append(dt, dd);
    });
    exifContainer.hidden = !hasAny;
}

function renderEmpty() {
    currentId = null;
    currentOrientation = 1;
    zoom = 100;
    if (zoomSlider) zoomSlider.value = '100';
    if (preview) { preview.removeAttribute('src'); preview.alt = ''; preview.hidden = true; preview.style.transform = ''; }
    if (emptyState) emptyState.hidden = false;
    if (controls) controls.hidden = true;
    if (meta) meta.hidden = true;
    clearMeta();
    setFit('contain');
    emitSelectionChange();
    focusCanvas();
}

function renderLinks(image) {
    const publicUrl = image?.publicUrl || '';
    const previewUrl = publicUrl || image?.downloadUrl || '';
    const supported = Boolean(image && canPublishImage(image.type));
    if (sharing) sharing.hidden = !image;
    if (linkInput) linkInput.value = publicUrl;
    if (linkRow) linkRow.hidden = !publicUrl;
    if (linkLabel) linkLabel.hidden = !publicUrl;
    if (copyButton) copyButton.disabled = !publicUrl;
    if (openLink) {
        openLink.hidden = !previewUrl;
        if (previewUrl) openLink.href = previewUrl; else openLink.removeAttribute('href');
        openLink.textContent = publicUrl ? 'Open in new tab' : 'Open private preview';
    }
    if (publishButton) {
        publishButton.hidden = !image || (!supported && !publicUrl);
        publishButton.disabled = pending.has(image?.id);
        publishButton.textContent = publicUrl ? 'Unpublish' : 'Publish image';
    }
    if (linkInfo) linkInfo.textContent = !image ? '' : publicUrl
        ? 'Anyone with this URL can view the image without signing in.'
        : supported ? 'Private. Publish to get a permanent direct link.'
            : 'Private. Public links support JPEG, PNG, GIF, WebP and AVIF.';
}

function renderImage(image, focus = true) {
    if (!image) { renderEmpty(); return; }
    if (currentId !== image.id && linkStatus) linkStatus.textContent = '';
    currentId = image.id;
    currentOrientation = image.exif?.orientation ?? 1;
    if (zoomSlider) zoomSlider.value = '100';
    zoom = 100;

    if (preview) {
        const src = image.blobUrl || image.downloadUrl || '';
        if (src) preview.src = src; else preview.removeAttribute('src');
        preview.alt = image.alt || image.title || image.name;
        preview.hidden = false;
    }
    if (emptyState) emptyState.hidden = true;
    if (controls) controls.hidden = false;
    if (meta) meta.hidden = false;
    setFit(currentFit || 'contain');

    if (nameEl) nameEl.textContent = image.title || image.name;
    if (filenameEl) filenameEl.textContent = image.name;
    if (dimensionsEl) dimensionsEl.textContent = image.width && image.height ? `${image.width} × ${image.height}px` : '—';
    if (sizeEl) sizeEl.textContent = Utils.formatBytes(image.size);
    if (typeEl) typeEl.textContent = image.type || 'Unknown';
    if (altEl) altEl.textContent = image.alt || '—';
    if (takenEl) {
        let label = '—';
        if (image.capturedAt) { const f = Utils.formatDateTime(image.capturedAt); label = f !== '—' ? f : image.capturedAt; }
        else if (image.exif?.dateTimeOriginal) label = image.exif.dateTimeOriginal.replace(/\0/g, '').trim();
        takenEl.textContent = label || '—';
    }

    renderLinks(image);
    renderExif(image.exif);
    applyTransform();
    emitSelectionChange();
    if (focus) focusCanvas();
}

export function init() {
    if (initialized) return;
    canvas = document.querySelector('[data-image-canvas]');
    preview = canvas?.querySelector('[data-image-preview]');
    emptyState = canvas?.querySelector('[data-image-empty]');
    controls = document.querySelector('[data-image-controls]');
    fitButtons = controls ? Array.from(controls.querySelectorAll('[data-image-fit]')) : [];
    zoomSlider = controls?.querySelector('[data-image-zoom]');
    meta = document.querySelector('[data-image-meta]');
    nameEl = document.querySelector('[data-image-name]');
    filenameEl = document.querySelector('[data-image-filename]');
    dimensionsEl = document.querySelector('[data-image-dimensions]');
    sizeEl = document.querySelector('[data-image-size]');
    typeEl = document.querySelector('[data-image-type]');
    altEl = document.querySelector('[data-image-alt]');
    takenEl = document.querySelector('[data-image-taken]');
    linkInput = document.querySelector('[data-image-link]');
    openLink = document.querySelector('[data-image-open]');
    exifContainer = document.querySelector('[data-image-exif]');
    exifList = document.querySelector('[data-image-exif-list]');

    sharing = document.querySelector('[data-image-sharing]');
    copyButton = document.querySelector('[data-image-copy]');
    publishButton = document.querySelector('[data-image-publish]');
    linkRow = document.querySelector('[data-image-link-row]');
    linkLabel = document.querySelector('[data-image-link-label]');
    linkInfo = document.querySelector('[data-image-link-info]');
    linkStatus = document.querySelector('[data-image-link-status]');

    copyButton?.addEventListener('click', async () => {
        const url = linkInput.value;
        const id = currentId;
        if (!url) return;
        const copied = await Utils.copyToClipboard(url);
        if (id !== currentId || linkInput.value !== url) return;
        linkStatus.textContent = copied ? 'Direct image link copied.' : 'Automatic copy is unavailable. Copy the selected link manually.';
        if (!copied) { linkInput.focus(); linkInput.select(); }
    });

    publishButton?.addEventListener('click', async () => {
        const image = ImageStore.getImage(currentId);
        if (!image || pending.has(image.id)) return;
        const publish = !image.publicUrl;
        if (publish && !window.confirm('Publish this image? Anyone with the link can view it, including embedded image metadata.')) return;
        pending.add(image.id);
        renderLinks(image);
        linkStatus.textContent = publish ? 'Publishing…' : 'Unpublishing…';
        try {
            await ImageStore.setPublic(image.id, publish);
            if (currentId === image.id) linkStatus.textContent = publish
                ? 'Image published. Copy the direct link to share it.'
                : 'Public copy removed. External caches may still have it.';
        } catch (err) {
            if (currentId === image.id) linkStatus.textContent = err.message || 'Could not change image visibility.';
        } finally {
            pending.delete(image.id);
            if (currentId === image.id) renderLinks(ImageStore.getImage(image.id));
        }
    });

    fitButtons.forEach(b => b.addEventListener('click', () => { const fit = b.dataset.imageFit; if (fit) setFit(fit); }));
    if (zoomSlider) {
        zoomSlider.addEventListener('input', e => setZoom(e.target.value));
        zoomSlider.addEventListener('change', e => setZoom(e.target.value));
    }

    ImageStore.subscribe(items => {
        if (!currentId) { if (items.length === 0) renderEmpty(); return; }
        const match = items.find(i => i.id === currentId);
        if (!match) renderEmpty(); else renderImage(match, false);
    });

    renderEmpty();
    initialized = true;
}

export function selectImage(id) {
    const image = ImageStore.getImage(id);
    if (image) renderImage(image); else renderEmpty();
}

export function getSelectedId() { return currentId; }

export default { init, selectImage, getSelectedId };
