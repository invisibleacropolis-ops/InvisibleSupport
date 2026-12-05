// @ts-check
import { test, expect } from '@playwright/test';

test.describe('Viewer panels', () => {
  test('keeps the image, document, audio, and video viewers expanded without panel toggles', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');

    const imageViewer = page.locator('article[aria-labelledby="image-viewer"]');
    const documentViewer = page.locator('article[aria-labelledby="document-viewer"]');
    const audioPlayer = page.locator('article[aria-labelledby="audio-player"]');
    const videoPlayer = page.locator('article[aria-labelledby="video-player"]');

    await expect(imageViewer).toBeVisible();
    await expect(documentViewer).toBeVisible();
    await expect(audioPlayer).toBeVisible();
    await expect(videoPlayer).toBeVisible();
    await expect(imageViewer).not.toHaveClass(/\bis-collapsed\b/);
    await expect(documentViewer).not.toHaveClass(/\bis-collapsed\b/);
    await expect(audioPlayer).not.toHaveClass(/\bis-collapsed\b/);
    await expect(videoPlayer).not.toHaveClass(/\bis-collapsed\b/);
    await expect(imageViewer.locator('[data-panel-toggle]')).toHaveCount(0);
    await expect(documentViewer.locator('[data-panel-toggle]')).toHaveCount(0);
    await expect(audioPlayer.locator('[data-panel-toggle]')).toHaveCount(0);
    await expect(videoPlayer.locator('[data-panel-toggle]')).toHaveCount(0);
  });

  test('snaps move and resize to the grid, docks without overlap, and restores the saved desktop layout', async ({ page }) => {
    await page.goto('/');
    const grid = page.locator('.portal__grid');
    await expect(grid).toHaveClass(/is-workspace/);
    await expect(grid.locator('[data-workspace-panel]')).toHaveCount(13);
    await expect(grid.locator('.workspace-move:visible')).toHaveCount(13);
    await expect(grid.locator('.workspace-resize:visible')).toHaveCount(13);
    const gallery = grid.locator('[data-workspace-panel="image-gallery"]');
    const viewer = grid.locator('[data-workspace-panel="image-viewer"]');
    const geom = card => card.evaluate(el => ['x', 'y', 'w', 'h'].map(k => parseInt(el.style.getPropertyValue(`--panel-${k}`))));
    const [x, y, w, h] = await geom(gallery);
    const move = page.getByRole('button', { name: 'Move Image gallery', exact: true });
    const handle = await move.boundingBox();
    if (!handle) throw new Error('Expected the move handle');
    await page.mouse.move(handle.x + 8, handle.y + 8);
    await page.mouse.down();
    await page.mouse.move(handle.x + 45, handle.y + 39);
    await page.mouse.up();
    expect(await geom(gallery)).toEqual([x + 48, y + 24, w, h]);
    expect((await geom(viewer))[1]).toBeGreaterThan(y);

    const resize = page.getByRole('button', { name: 'Resize Image gallery', exact: true });
    await resize.press('ArrowDown');
    await resize.press('ArrowRight');
    expect(await geom(gallery)).toEqual([x + 48, y + 24, w + 24, h + 24]);
    await resize.evaluate(el => el.scrollIntoView({ block: 'center' }));
    const grip = await resize.boundingBox();
    if (!grip) throw new Error('Expected the resize handle');
    await page.mouse.move(grip.x + 5, grip.y + 5);
    await page.mouse.down();
    await page.mouse.move(grip.x - 19, grip.y - 19);
    await page.mouse.up();
    expect(await geom(gallery)).toEqual([x + 48, y + 24, w, h]);

    const dock = page.getByRole('combobox', { name: 'Dock Image gallery', exact: true });
    await dock.selectOption('right');
    const docked = await geom(gallery);
    const width = await grid.evaluate(el => el.clientWidth);
    expect(docked[0] + docked[2]).toBe(Math.floor(width / 24) * 24);

    await page.reload();
    await expect(dock).toHaveValue('right');
    expect(await geom(gallery)).toEqual(docked);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(grid).not.toHaveClass(/is-workspace/);
    await expect(dock).toBeHidden();
    expect((await viewer.boundingBox())?.y).toBeGreaterThan((await gallery.boundingBox())?.y ?? 0);
    await page.setViewportSize({ width: 1280, height: 720 });
    await expect(dock).toBeVisible();
    expect(await geom(gallery)).toEqual(docked);
    await page.getByRole('button', { name: 'Reset layout', exact: true }).click();
    expect(await geom(gallery)).toEqual([x, y, w, h]);
  });

  test('provides native audio transport and an optional playlist queue', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');

    const player = page.locator('article[aria-labelledby="audio-player"]');
    const audio = player.locator('[data-audio-element]');
    const playlistToggle = player.locator('[data-audio-playlist-enabled]');
    const playlistLoop = player.locator('[data-audio-loop] option[value="playlist"]');
    const queue = player.locator('[data-audio-queue]');

    await expect(audio).toHaveAttribute('controls', '');
    await expect(audio).toHaveAttribute('preload', 'metadata');
    await expect(playlistToggle).not.toBeChecked();
    await expect(playlistLoop).toHaveAttribute('disabled', '');
    await expect(queue).toBeHidden();

    await playlistToggle.check();

    await expect(playlistToggle).toBeChecked();
    await expect(playlistLoop).not.toHaveAttribute('disabled', '');
    await expect(queue).toBeVisible();
    await expect(queue.locator('[data-audio-queue-count]')).toHaveText('0 queued');

    await player.locator('[data-audio-loop]').selectOption('playlist');
    await expect(player.locator('[data-audio-loop]')).toHaveValue('playlist');

    await playlistToggle.uncheck();

    await expect(queue).toBeHidden();
    await expect(playlistLoop).toHaveAttribute('disabled', '');
    await expect(player.locator('[data-audio-loop]')).toHaveValue('off');
  });

  test('provides native video transport and an optional playlist queue', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('networkidle');

    const player = page.locator('article[aria-labelledby="video-player"]');
    const video = player.locator('[data-video-element]');
    const playlistToggle = player.locator('[data-video-playlist-enabled]');
    const playlistLoop = player.locator('[data-video-loop] option[value="playlist"]');
    const queue = player.locator('[data-video-queue]');

    await expect(video).toHaveAttribute('controls', '');
    await expect(video).toHaveAttribute('preload', 'metadata');
    await expect(video).toHaveAttribute('playsinline', '');
    await expect(playlistToggle).not.toBeChecked();
    await expect(playlistLoop).toHaveAttribute('disabled', '');
    await expect(queue).toBeHidden();

    await playlistToggle.check();

    await expect(playlistLoop).not.toHaveAttribute('disabled', '');
    await expect(queue).toBeVisible();
    await expect(queue.locator('[data-video-queue-count]')).toHaveText('0 queued');

    await player.locator('[data-video-loop]').selectOption('playlist');
    await expect(player.locator('[data-video-loop]')).toHaveValue('playlist');

    await playlistToggle.uncheck();

    await expect(queue).toBeHidden();
    await expect(playlistLoop).toHaveAttribute('disabled', '');
    await expect(player.locator('[data-video-loop]')).toHaveValue('off');
  });

  test('provides independent, dockable audio and video upload panels', async ({ page }) => {
    await page.goto('/');
    const audioUpload = page.locator('article[aria-labelledby="audio-upload-title"]');
    const videoUpload = page.locator('article[aria-labelledby="video-upload-title"]');
    const audioInput = audioUpload.locator('[data-media-file-input]');
    const videoInput = videoUpload.locator('[data-media-file-input]');

    await expect(audioUpload).toBeVisible();
    await expect(videoUpload).toBeVisible();
    await expect(audioInput).toHaveAttribute('accept', /audio\/\*/);
    await expect(videoInput).toHaveAttribute('accept', /video\/\*/);
    await expect(audioUpload.locator('[data-media-upload-queue]')).toBeHidden();
    await expect(videoUpload.locator('[data-media-upload-queue]')).toBeHidden();

    const initialWidth = (await audioUpload.boundingBox())?.width ?? 0;
    await audioUpload.getByRole('combobox', { name: 'Dock Audio Upload' }).selectOption('full');
    await expect.poll(async () => (await audioUpload.boundingBox())?.width ?? 0).toBeGreaterThan(initialWidth);
    const audioBox = await audioUpload.boundingBox();
    const videoBox = await videoUpload.boundingBox();
    expect(videoBox?.y).toBeGreaterThan((audioBox?.y ?? 0) + (audioBox?.height ?? 0));
  });
});
