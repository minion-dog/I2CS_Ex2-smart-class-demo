// =====================================================================
//  course-info.js - a course's links and syllabus (decision 92)
// =====================================================================
// Maor, 30 Nov 2026: "beside the assignments and lessons we can add a link to the Zoom recordings,
// and other links, like WhatsApp, mail etc., and a syllabus spot". The lecturer keeps a short list of
// links (each with a name) and the syllabus (a link to its file, a short text, or both); the students
// see them on their course page. Only links are kept: no file is stored (the free plan keeps none).
// No network, no screen here.

/** Limits (the same numbers are in firestore.rules and server/server.py). */
export const INFO = Object.freeze({
    LINKS_MAX: 12,
    LABEL_MAX: 60,
    URL_MAX: 500,
    TEXT_MAX: 6000
});

/** A plain e-mail address, turned into a mailto: link. */
const EMAIL = /^[^@\s/:]{1,64}@[^@\s/:]{1,120}\.[A-Za-z]{2,}$/;

/**
 * A link the students can open: a web address (https), an e-mail (mailto:) or a phone (tel:).
 * A plain e-mail address becomes mailto:, and an address with no scheme gets https://.
 * @param {string} raw - what the lecturer typed
 * @returns {string|null} the link, or null when it is not one
 */
export function cleanLink(raw)
{
    const s = String(raw === null || raw === undefined ? '' : raw).trim();
    if (s === '' || s.length > INFO.URL_MAX || /\s/.test(s))
    {
        return null;
    }
    if (EMAIL.test(s))
    {
        return 'mailto:' + s;
    }
    const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(s) ? s : 'https://' + s;
    let u;
    try
    {
        u = new URL(withScheme);
    }
    catch (e)
    {
        return null;
    }
    if (u.protocol === 'https:' || u.protocol === 'http:')
    {
        return u.hostname.includes('.') ? withScheme : null;
    }
    if (u.protocol === 'mailto:')
    {
        return EMAIL.test(decodeURIComponent(u.pathname)) ? withScheme : null;
    }
    if (u.protocol === 'tel:')
    {
        return /^\+?[0-9-]{6,20}$/.test(u.pathname) ? withScheme : null;
    }
    return null;
}

/**
 * The kind of a link, for its icon and its default name.
 * @param {string} url - a clean link
 * @returns {string} 'zoom' | 'whatsapp' | 'mail' | 'phone' | 'drive' | 'moodle' | 'youtube' | 'web'
 */
export function linkKind(url)
{
    const s = String(url || '').toLowerCase();
    if (s.startsWith('mailto:'))
    {
        return 'mail';
    }
    if (s.startsWith('tel:'))
    {
        return 'phone';
    }
    let host = '';
    try
    {
        host = new URL(s).hostname;
    }
    catch (e)
    {
        return 'web';
    }
    const is = (h) => host === h || host.endsWith('.' + h);
    if (is('zoom.us') || is('zoom.com'))
    {
        return 'zoom';
    }
    if (is('whatsapp.com') || host === 'wa.me')
    {
        return 'whatsapp';
    }
    if (is('drive.google.com') || is('docs.google.com'))
    {
        return 'drive';
    }
    if (host.includes('moodle'))
    {
        return 'moodle';
    }
    if (is('youtube.com') || host === 'youtu.be')
    {
        return 'youtube';
    }
    return 'web';
}

/** The icon of each kind of link. */
export const LINK_ICONS = Object.freeze({ zoom: '🎥', whatsapp: '💬', mail: '✉️', phone: '📞', drive: '📁', moodle: '🎓', youtube: '▶️', web: '🔗' });

/**
 * Checks the lecturer's links before they are kept: each has a link; a missing name gets none ('',
 * the page then shows the kind's name); at most LINKS_MAX.
 * @param {{label?:string, url?:string}[]} rows - the rows of the form (empty rows are left out)
 * @returns {{links:{label:string, url:string}[], bad:number[]}} the clean links, and the rows (0-based) whose link is not one
 */
export function cleanLinks(rows)
{
    const links = [];
    const bad = [];
    (rows || []).forEach((r, i) =>
    {
        const label = String((r && r.label) || '').trim().slice(0, INFO.LABEL_MAX);
        const rawUrl = String((r && r.url) || '').trim();
        if (rawUrl === '' && label === '')
        {
            return;
        }
        const url = cleanLink(rawUrl);
        if (url === null)
        {
            bad.push(i);
            return;
        }
        links.push({ label: label, url: url });
    });
    return { links: links.slice(0, INFO.LINKS_MAX), bad: bad };
}

/**
 * The course's information as it is kept: links, the syllabus's link and its text.
 * @param {{links?:object[], syllabusUrl?:string, syllabusText?:string}} info - from the form
 * @returns {{links:{label:string, url:string}[], syllabusUrl:string, syllabusText:string}} the clean one
 * @throws {Error} 'bad-link' (with .rows) when a link, or the syllabus's link, is not a link
 */
export function cleanInfo(info)
{
    const i = info || {};
    const got = cleanLinks(i.links);
    const rawSyl = String(i.syllabusUrl || '').trim();
    const syl = rawSyl === '' ? '' : cleanLink(rawSyl);
    if (got.bad.length > 0 || syl === null)
    {
        const e = new Error('bad-link');
        e.rows = got.bad;
        e.syllabus = syl === null;
        throw e;
    }
    return { links: got.links, syllabusUrl: syl, syllabusText: String(i.syllabusText || '').trim().slice(0, INFO.TEXT_MAX) };
}

/**
 * Whether there is anything to show the students.
 * @param {?object} info - kept information
 * @returns {boolean} true when it has a link or a syllabus
 */
export function hasInfo(info)
{
    return Boolean(info && ((info.links && info.links.length > 0) || info.syllabusUrl || info.syllabusText));
}
