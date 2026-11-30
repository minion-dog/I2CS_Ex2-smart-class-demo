// Tests of a course's links and syllabus (decision 92).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { INFO, cleanLink, linkKind, cleanLinks, cleanInfo, hasInfo } from '../js/core/course-info.js';

test('TC-CIN-1: a link is a web address, an e-mail or a phone; each gets its kind', () =>
{
    assert.equal(cleanLink('https://ariel-ac-il.zoom.us/rec/share/x'), 'https://ariel-ac-il.zoom.us/rec/share/x');
    assert.equal(cleanLink('chat.whatsapp.com/AbC'), 'https://chat.whatsapp.com/AbC', 'no scheme: https is added');
    assert.equal(cleanLink(' lecturer@ariel.ac.il '), 'mailto:lecturer@ariel.ac.il');
    assert.equal(cleanLink('tel:+972-50-1234567'), 'tel:+972-50-1234567');
    assert.equal(cleanLink('mailto:lecturer@ariel.ac.il'), 'mailto:lecturer@ariel.ac.il', 'a kept e-mail link stays as it is');
    for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'hello', 'https://a b', '', 'mailto:nobody', 'x'.repeat(501)])
    {
        assert.equal(cleanLink(bad), null, bad.slice(0, 30));
    }
    assert.deepEqual(['https://x.zoom.us/rec', 'https://chat.whatsapp.com/a', 'https://wa.me/972', 'mailto:a@b.co', 'tel:+97250',
        'https://drive.google.com/x', 'https://moodle.ariel.ac.il/c', 'https://youtu.be/x', 'https://example.org'].map(linkKind),
    ['zoom', 'whatsapp', 'whatsapp', 'mail', 'phone', 'drive', 'moodle', 'youtube', 'web']);
});

test('TC-CIN-2: the form is checked as a whole: empty rows out, bad rows named, at most 12, the syllabus too', () =>
{
    const got = cleanLinks([{ label: ' Zoom ', url: 'https://x.zoom.us/r' }, { label: '', url: '' }, { label: 'Bad', url: 'nope' }]);
    assert.deepEqual(got, { links: [{ label: 'Zoom', url: 'https://x.zoom.us/r' }], bad: [2] });
    assert.equal(cleanLinks(Array.from({ length: 20 }, (_, i) => ({ label: '', url: 'https://a.b/' + i }))).links.length, INFO.LINKS_MAX);
    const e = (() =>
    {
        try
        {
            cleanInfo({ links: [{ url: 'nope' }], syllabusUrl: 'also nope' });
        }
        catch (err)
        {
            return err;
        }
        return null;
    })();
    assert.equal(e.message, 'bad-link');
    assert.deepEqual(e.rows, [0]);
    assert.equal(e.syllabus, true);
    const ok = cleanInfo({ links: [], syllabusUrl: '', syllabusText: ' Week 1 ' + 'x'.repeat(7000) });
    assert.equal(ok.syllabusText.length, INFO.TEXT_MAX);
    assert.equal(hasInfo(cleanInfo({})), false);
    assert.equal(hasInfo({ links: [], syllabusUrl: '', syllabusText: 'Week 1' }), true);
});
