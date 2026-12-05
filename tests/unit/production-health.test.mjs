import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { checkProduction } from '../../scripts/check-production.mjs';

const image = await readFile(new URL('../fixtures/production-health.png', import.meta.url));
const config = {
    projectUrl: 'https://portal.example.test', publishableKey: 'sb_publishable_test', publicImagesBucket: 'public-images',
};
const isDatabase = url => url.pathname.startsWith('/rest/');
const databaseOk = () => Response.json([{ status: 'ok', schema_version: 1 }]);
const imageOk = () => new Response(image, { headers: { 'Content-Type': 'image/png' } });

test('checks the database with a publishable key and the shared image anonymously', async () => {
    const results = await checkProduction({ config, fetcher: async (url, options) => {
        assert.equal(url.origin, config.projectUrl);
        assert.equal(options.method, 'GET');
        assert.equal(options.redirect, 'error');
        assert.ok(options.signal);
        assert.equal(options.headers.authorization, undefined);
        if (isDatabase(url)) {
            assert.equal(url.pathname, '/rest/v1/invisible_support_health');
            assert.equal(url.searchParams.get('limit'), '1');
            assert.equal(options.headers.apikey, config.publishableKey);
            return databaseOk();
        }
        assert.equal(url.pathname, '/storage/v1/object/public/public-images/_health/invisible-support-v1.png');
        assert.equal(options.headers.apikey, undefined);
        return imageOk();
    } });
    assert.deepEqual(results.map(r => r.ok), [true, true]);
});

test('reports both failures when the database row or image bytes are wrong', async () => {
    const results = await checkProduction({ config, fetcher: async url => isDatabase(url)
        ? Response.json([]) : new Response('not the image', { headers: { 'Content-Type': 'image/png' } }) });
    assert.deepEqual(results.map(r => r.ok), [false, false]);
    assert.match(results[0].detail, /Health row/);
    assert.match(results[1].detail, /do not match/);
});

test('rejects an HTML response served in place of the PNG', async () => {
    const results = await checkProduction({ config, fetcher: async url => isDatabase(url)
        ? databaseOk() : new Response(image, { headers: { 'Content-Type': 'text/html' } }) });
    assert.equal(results[0].ok, true);
    assert.match(results[1].detail, /Expected image\/png/);
});

test('retries a transient failure once but does not retry an absent fixture', async () => {
    let databaseCalls = 0;
    let imageCalls = 0;
    const results = await checkProduction({ config, fetcher: async url => {
        if (isDatabase(url)) return ++databaseCalls === 1 ? new Response(null, { status: 503 }) : databaseOk();
        imageCalls++;
        return new Response(null, { status: 404 });
    } });
    assert.equal(databaseCalls, 2);
    assert.equal(imageCalls, 1);
    assert.equal(results[0].ok, true);
    assert.match(results[1].detail, /404/);
});

test('refuses a privileged key before making any requests', async () => {
    await assert.rejects(checkProduction({ config: { ...config, publishableKey: 'sb_secret_test' },
        fetcher: () => assert.fail('no request should be issued') }), /publishable key/);
});
