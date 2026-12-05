import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { SUPABASE_CONFIG } from '../src/shared/config/supabase.js';

const fixture = new URL('../tests/fixtures/production-health.png', import.meta.url);
const objectKey = '_health/invisible-support-v1.png';
const databaseQuery = '/rest/v1/invisible_support_health?select=status,schema_version&status=eq.ok&limit=1';

async function get(fetcher, url, headers) {
    const request = () => fetcher(url, {
        method: 'GET', headers, redirect: 'error', signal: AbortSignal.timeout(8000),
    });
    let response;
    for (let attempt = 0; attempt < 2; attempt++) {
        try { response = await request(); }
        catch (error) {
            if (attempt === 1) throw new Error(`Request failed: ${error.cause?.code || error.message}`);
            continue;
        }
        if (!attempt && (response.status >= 500 || response.status === 429)) {
            await response.body?.cancel();
            continue;
        }
        break;
    }
    if (response.status !== 200) {
        await response.body?.cancel();
        throw new Error(`Expected HTTP 200, got ${response.status}.`);
    }
    return response;
}

export async function checkProduction({ config = SUPABASE_CONFIG, fetcher = globalThis.fetch } = {}) {
    const { projectUrl, publishableKey, publicImagesBucket } = config;
    const origin = new URL(projectUrl).origin;
    if (!origin.startsWith('https:') || !publishableKey?.startsWith('sb_publishable_') || !publicImagesBucket) {
        throw new Error('Set an HTTPS Supabase URL, a publishable key, and the public images bucket.');
    }
    const expectedImage = await readFile(fixture);
    const checks = [
        ['Database', async () => {
            const response = await get(fetcher, new URL(databaseQuery, origin), {
                apikey: publishableKey, accept: 'application/json', 'cache-control': 'no-cache',
            });
            const rows = await response.json();
            if (!Array.isArray(rows) || rows.length !== 1 || rows[0]?.status !== 'ok' || rows[0]?.schema_version !== 1) {
                throw new Error('Health row is missing or has an unexpected schema version.');
            }
            return 'read the synthetic health row with the publishable key';
        }],
        ['Public image', async () => {
            const path = `/storage/v1/object/public/${encodeURIComponent(publicImagesBucket)}/${objectKey}`;
            const response = await get(fetcher, new URL(path, origin), { 'cache-control': 'no-cache' });
            if (response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'image/png') {
                await response.body?.cancel();
                throw new Error('Expected image/png.');
            }
            if (!Buffer.from(await response.arrayBuffer()).equals(expectedImage)) throw new Error('PNG bytes do not match the fixture.');
            return 'fetched the expected PNG bytes without credentials';
        }],
    ];
    return Promise.all(checks.map(async ([name, check]) => {
        const start = performance.now();
        try { return { name, ok: true, detail: await check(), ms: Math.round(performance.now() - start) }; }
        catch (error) { return { name, ok: false, detail: error.message }; }
    }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    try {
        const results = await checkProduction();
        for (const { name, ok, detail, ms } of results) {
            if (ok) console.log(`OK   ${name}: ${detail} (${ms} ms)`);
            else console.error(`FAIL ${name}: ${detail}`);
        }
        if (results.some(result => !result.ok)) process.exitCode = 1;
    } catch (error) {
        console.error(`FAIL ${error.message}`);
        process.exitCode = 1;
    }
}
