import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { SUPABASE_CONFIG } from '../../src/shared/config/supabase.js';

const { projectUrl, bucket, publicImagesBucket } = SUPABASE_CONFIG;
const sdk = readFileSync(new URL('../../node_modules/@supabase/supabase-js/dist/umd/supabase.js', import.meta.url), 'utf8');
const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j8ioAAAAASUVORK5CYII=', 'base64');
const owner = '0153ceae-17a0-48d2-ad29-979d4f766601';
const user = { id: owner, email: 'owner@example.test', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} };
const existing = 'test-image';
const originalPath = `${owner}/images/${existing}/hello%20world.png`;
const publicPrefix = `${projectUrl}/storage/v1/object/public/${publicImagesBucket}/`;

async function installMock(page, { seeded = true, migration = true } = {}) {
    const rows = new Map(seeded ? [[existing, { id: existing, name: 'hello world.png', title: 'Existing image',
        owner_id: owner, kind: 'image', mime_type: 'image/png', size_bytes: pixel.length,
        storage_path: originalPath, ...(migration ? { public_path: null } : {}) }]] : []);
    const privateFiles = new Set(seeded ? [originalPath] : []);
    const publicFiles = new Set();
    const copies = [];
    const calls = [];
    await page.route('https://documentcloud.adobe.com/**', route => route.fulfill({ body: '' }));
    await page.route('https://esm.sh/@supabase/supabase-js@**', route => route.fulfill({
        contentType: 'application/javascript', headers: { 'Access-Control-Allow-Origin': '*' },
        body: `${sdk}\nexport const { createClient } = supabase;`,
    }));
    await page.addInitScript(({ user, key }) => {
        const expires_at = Math.floor(Date.now() / 1000) + 3600;
        const payload = btoa(JSON.stringify({ sub: user.id, exp: expires_at }));
        localStorage.setItem(key, JSON.stringify({ user, expires_at, access_token: `eyJhbGciOiJIUzI1NiJ9.${payload}.test`, refresh_token: 'test-refresh' }));
    }, { user, key: `sb-${new URL(projectUrl).hostname.split('.')[0]}-auth-token` });
    await page.context().route(`${projectUrl}/**`, async route => {
        const request = route.request();
        const { pathname, searchParams } = new URL(request.url());
        const method = request.method();
        const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS' };
        const json = (data, status = 200) => route.fulfill({ json: data, status, headers });
        if (method === 'OPTIONS') return route.fulfill({ status: 204, headers });
        calls.push({ pathname, method, auth: request.headers().authorization });
        if (pathname === '/auth/v1/user') return json(user);
        if (pathname === '/auth/v1/logout') return route.fulfill({ status: 204, headers });
        if (pathname === '/rest/v1/assets') {
            const id = searchParams.get('id')?.replace(/^eq\./, '');
            const kind = searchParams.get('kind')?.replace(/^eq\./, '');
            if (method === 'GET') {
                const matches = [...rows.values()].filter(row => (!id || row.id === id) && (!kind || row.kind === kind));
                return json(request.headers().accept?.includes('vnd.pgrst.object') ? matches[0] : matches);
            }
            if (method === 'POST') {
                for (const row of request.postDataJSON()) rows.set(row.id, { public_path: null, ...row });
                return route.fulfill({ status: 201, headers });
            }
            if (method === 'PATCH') {
                const row = rows.get(id);
                Object.assign(row, request.postDataJSON());
                return json(row);
            }
            if (method === 'DELETE') {
                rows.delete(id);
                return route.fulfill({ status: 204, headers });
            }
        }
        if (pathname === '/storage/v1/object/copy') {
            const copy = request.postDataJSON();
            copies.push(copy);
            if (copy.bucketId !== bucket || !privateFiles.has(copy.sourceKey) || copy.destinationBucket !== publicImagesBucket) return json({ message: 'Copy failed' }, 400);
            publicFiles.add(copy.destinationKey);
            return json({ Key: copy.destinationKey });
        }
        if (method === 'DELETE' && pathname.startsWith('/storage/v1/object/')) {
            const objects = pathname.endsWith(`/${publicImagesBucket}`) ? publicFiles : privateFiles;
            for (const path of request.postDataJSON().prefixes) objects.delete(path);
            return json([]);
        }
        const privateUpload = `/storage/v1/object/${bucket}/`;
        if (method === 'POST' && pathname.startsWith(privateUpload)) {
            const path = decodeURIComponent(pathname.slice(privateUpload.length));
            privateFiles.add(path);
            return json({ Key: `${bucket}/${path}` });
        }
        if (pathname.startsWith('/storage/v1/object/sign/')) {
            if (method === 'POST') return json({ signedURL: `${pathname.replace('/storage/v1', '')}?token=private-preview` });
            return route.fulfill({ body: pixel, headers, contentType: 'image/png' });
        }
        if (request.url().startsWith(publicPrefix) && publicFiles.has(pathname.split('/').slice(6).join('/'))) {
            return route.fulfill({ body: pixel, contentType: 'image/png', headers });
        }
        return json({ message: 'Not found' }, 404);
    });
    return { rows, copies, calls, privateFiles, publicFiles };
}

test('publishes a private image, copies the direct HTTPS URL, and revokes it without touching the original', async ({ page, context }) => {
    const backend = await installMock(page);
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('/');
    const image = page.getByRole('button', { name: /Existing image/ });
    await image.click();
    const input = page.getByRole('textbox', { name: 'Public direct image link' });
    await expect(input).toBeHidden();
    await expect(page.getByRole('link', { name: 'Open private preview' })).toHaveAttribute('href', /\?token=/);
    page.once('dialog', dialog => dialog.accept());
    await page.getByRole('button', { name: 'Publish image' }).click();
    await expect(input).toBeVisible();
    const link = await input.inputValue();
    expect(link.startsWith(publicPrefix)).toBe(true);
    expect(new URL(link).search).toBe('');
    expect(link).toMatch(/\.png$/);
    expect(backend.copies[0].sourceKey).toBe(originalPath);
    await page.locator('[data-image-copy]').click();
    await expect(page.locator('[data-image-link-status]')).toContainText('Direct image link copied');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toEqual(link);
    await expect(page.getByRole('link', { name: 'Open in new tab' }).first()).toHaveAttribute('href', link);

    const guest = await context.newPage();
    const response = await guest.goto(link);
    expect(response?.headers()['content-type']).toBe('image/png');
    expect(await response?.body()).toEqual(pixel);
    expect(backend.calls.find(call => call.pathname.includes('/object/public/'))?.auth).toBeUndefined();
    await guest.close();

    await page.reload();
    await image.click();
    await expect(input).toHaveValue(link);
    await page.getByRole('button', { name: 'Unpublish', exact: true }).click();
    await expect(input).toBeHidden();
    await expect(page.locator('[data-image-link-status]')).toContainText('Public copy removed');
    expect(backend.publicFiles.size).toBe(0);
    expect(backend.privateFiles.has(originalPath)).toBe(true);

    page.once('dialog', dialog => dialog.accept());
    await page.getByRole('button', { name: 'Publish image' }).click();
    await expect(input).toBeVisible();
    expect(await input.inputValue()).not.toBe(link);
    await page.locator('.image-gallery__delete').click();
    await expect(image).toBeHidden();
    expect(backend.publicFiles.size).toBe(0);
    expect(backend.privateFiles.size).toBe(0);
});

test('uploads and publishes an opted-in image and offers manual copying when browser copy is blocked', async ({ page }) => {
    const backend = await installMock(page, { seeded: false });
    await page.addInitScript(() => {
        Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('blocked')) } });
        document.execCommand = () => false;
    });
    await page.goto('/');
    await expect(page.locator('[data-supabase-signout]')).toBeVisible();
    await expect(page.locator('[data-image-upload-public]')).not.toBeChecked();
    await page.locator('[data-image-upload-public]').check();
    await page.locator('[data-image-file-input]').setInputFiles({ name: 'Image #1.png', mimeType: 'image/png', buffer: pixel });
    await page.getByRole('button', { name: 'Upload images', exact: true }).click();
    const input = page.locator('[data-image-link]');
    await expect(input).toHaveValue(/\/object\/public\/.*\.png$/);
    expect(backend.privateFiles.size).toBe(1);
    expect(backend.publicFiles.size).toBe(1);
    await page.locator('[data-image-copy]').click();
    await expect(page.locator('[data-image-link-status]')).toContainText('Copy the selected link manually');
    await expect(input).toBeFocused();
    expect(await input.evaluate(el => el.selectionEnd - el.selectionStart)).toBe((await input.inputValue()).length);
});

test('reports a missing backend migration without exposing a signed URL as a public link', async ({ page }) => {
    const backend = await installMock(page, { migration: false });
    await page.goto('/');
    await page.getByRole('button', { name: /Existing image/ }).click();
    page.once('dialog', dialog => dialog.accept());
    await page.getByRole('button', { name: 'Publish image' }).click();
    await expect(page.locator('[data-image-link-status]')).toContainText('Apply the public images migration');
    await expect(page.locator('[data-image-link-row]')).toBeHidden();
    expect(backend.publicFiles.size).toBe(0);
});
