// Tests of "transcribe from the link" (decision 91): what a link is, and its download.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { linkSource, recordingName } from '../js/core/recording-link.js';
import { downloadRecording } from '../js/ui/recorder.js';
import { AI_PROXY } from '../js/ai-config.js';

test('TC-RLK-1: a Drive file (by its id), Zoom, YouTube, a direct link, and what is not a link', () =>
{
    const id = '1AbC_dEf-GhIjKlMnOpQ';
    assert.deepEqual(linkSource('https://drive.google.com/file/d/' + id + '/view?usp=sharing'), { kind: 'drive', id: id });
    assert.deepEqual(linkSource('https://drive.google.com/open?id=' + id), { kind: 'drive', id: id });
    assert.deepEqual(linkSource('https://drive.usercontent.google.com/download?id=' + id + '&export=download'), { kind: 'drive', id: id });
    assert.equal(linkSource('https://drive.google.com/drive/folders/').kind, 'none', 'a folder is not a file');
    assert.equal(linkSource('https://ariel-ac-il.zoom.us/rec/share/abc?pwd=x').kind, 'zoom');
    assert.equal(linkSource('https://youtu.be/abcdef').kind, 'youtube');
    assert.equal(linkSource('https://www.youtube.com/watch?v=abc').kind, 'youtube');
    assert.equal(linkSource('https://files.example.org/lesson-3.mp4').kind, 'direct');
    assert.equal(linkSource('ftp://x/y.mp4').kind, 'none');
    assert.equal(linkSource('not a link').kind, 'none');
    assert.equal(recordingName('https://files.example.org/lesson-3.mp4', 'video/mp4'), 'lesson-3.mp4');
    assert.equal(recordingName('https://drive.google.com/file/d/x/view', 'audio/x-m4a'), 'recording.m4a');
});

test('TC-RLK-2: the download: Drive through the Worker with the sign-in, a direct link as it is, and each refusal in words', async () =>
{
    const real = globalThis.fetch;
    const asked = [];
    let answer = () => new Response(new Uint8Array([1, 2, 3, 4]), { status: 200, headers: { 'Content-Type': 'video/mp4', 'Content-Length': '4' } });
    globalThis.fetch = async (url, init) =>
    {
        asked.push({ url: url, init: init });
        return answer(url);
    };
    try
    {
        const seen = [];
        const file = await downloadRecording('https://drive.google.com/file/d/1AbC_dEf-GhIjKlMnOpQ/view', async () => 'TOKEN', (got, all) => seen.push([got, all]));
        assert.equal(asked[0].url, AI_PROXY + '/drive?id=1AbC_dEf-GhIjKlMnOpQ');
        assert.equal(asked[0].init.headers.Authorization, 'Bearer TOKEN');
        assert.equal(file.size, 4);
        assert.equal(file.type, 'video/mp4');
        assert.deepEqual(seen.at(-1), [4, 4]);
        await downloadRecording('https://files.example.org/l.m4a', null, () => {});
        assert.equal(asked[1].url, 'https://files.example.org/l.m4a', 'a direct link goes straight, with no token');
        const refused = async (url, token) => (await downloadRecording(url, token, () => {}).catch((e) => e)).message;
        assert.equal(await refused('https://us02web.zoom.us/rec/share/x', null), 'link-zoom');
        assert.equal(await refused('https://youtu.be/x', null), 'link-youtube');
        assert.equal(await refused('https://drive.google.com/file/d/1AbC_dEf-GhIjKlMnOpQ/view', null), 'link-drive-off');
        answer = () => new Response('<html></html>', { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
        assert.equal(await refused('https://example.org/page', null), 'link-not-file');
        answer = () => new Response(JSON.stringify({ error: { message: 'drive-not-public' } }), { status: 403 });
        assert.equal(await refused('https://drive.google.com/file/d/1AbC_dEf-GhIjKlMnOpQ/view', async () => 'T'), 'link-drive-private');
        answer = () => new Response('', { status: 500 });
        assert.equal(await refused('https://example.org/x.mp4', null), 'link-failed 500');
        answer = () => { throw new TypeError('Failed to fetch'); };
        assert.equal(await refused('https://example.org/x.mp4', null), 'link-no-download');
    }
    finally
    {
        globalThis.fetch = real;
    }
});
