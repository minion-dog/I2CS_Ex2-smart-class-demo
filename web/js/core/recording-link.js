// =====================================================================
//  recording-link.js - what a recording's link is, for "transcribe from the link"
// =====================================================================
// Decision 91 (Maor, 30 Nov 2026): the lesson's recording can be transcribed straight from the link
// the lecturer pasted for the students, not only from a file on his computer. A page can download:
//   - a Google Drive file shared as "anyone with the link" (through our AI Worker: Google's download
//     address does not let another site's page read it);
//   - a direct link to the file itself (.mp4, .m4a, ...), when its site lets pages download it.
// A Zoom or YouTube link opens a page, not the file, and needs a sign-in or a passcode; the page says
// what to do instead (download the recording, and choose the file). No network here.

/** Google Drive's id of a file: letters, digits, "-" and "_". */
const DRIVE_ID = /^[A-Za-z0-9_-]{10,100}$/;

/**
 * What kind of link this is, and how its recording can be downloaded.
 * @param {string} url - the link
 * @returns {{kind:string, id?:string}} kind: 'drive' (with the file's id), 'zoom', 'youtube',
 *          'direct' (any other web address: tried as the file itself), or 'none' (not a web address)
 */
export function linkSource(url)
{
    let u;
    try
    {
        u = new URL(String(url || '').trim());
    }
    catch (e)
    {
        return { kind: 'none' };
    }
    if (u.protocol !== 'https:' && u.protocol !== 'http:')
    {
        return { kind: 'none' };
    }
    const host = u.hostname.toLowerCase();
    if (host === 'zoom.us' || host.endsWith('.zoom.us') || host === 'zoom.com' || host.endsWith('.zoom.com'))
    {
        return { kind: 'zoom' };
    }
    if (host === 'youtu.be' || host === 'youtube.com' || host.endsWith('.youtube.com'))
    {
        return { kind: 'youtube' };
    }
    if (host === 'drive.google.com' || host === 'docs.google.com' || host === 'drive.usercontent.google.com')
    {
        const inPath = /\/file\/d\/([^/]+)/.exec(u.pathname);
        const id = inPath ? inPath[1] : (u.searchParams.get('id') || '');
        return DRIVE_ID.test(id) ? { kind: 'drive', id: id } : { kind: 'none' };
    }
    return { kind: 'direct' };
}

/**
 * A file name for the downloaded recording: the link's last part when it looks like a file name.
 * @param {string} url - the link
 * @param {string} type - the answer's media type
 * @returns {string} a name such as "lesson.mp4"
 */
export function recordingName(url, type)
{
    let last = '';
    try
    {
        last = decodeURIComponent(new URL(url).pathname.split('/').pop() || '');
    }
    catch (e)
    {
        last = '';
    }
    if (/^[^/\\]{1,120}\.[A-Za-z0-9]{2,5}$/.test(last))
    {
        return last;
    }
    const ext = String(type || '').split(';')[0].split('/')[1] || 'bin';
    return 'recording.' + ext.replace('x-', '').replace('mpeg', 'mp3').replace('quicktime', 'mov');
}
