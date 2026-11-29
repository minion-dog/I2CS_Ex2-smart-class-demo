// Tests of what is taken out of a student's work before the AI reads it
// (web/js/core/privacy.js; idea: Maayan Cohen): pure logic, no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PRIVACY, israeliIdValid, stripPersonal, removedCount, addRemoved } from '../js/core/privacy.js';

const ME = { name: 'Dana Levi', email: 'dana.levi@gmail.com' };

/**
 * Makes a valid Israeli ID from 8 digits (adds the check digit).
 * @param {string} eight - 8 digits
 * @returns {string} 9 digits
 */
function withCheck(eight)
{
    for (let d = 0; d <= 9; d++)
    {
        if (israeliIdValid(eight + d))
        {
            return eight + d;
        }
    }
    throw new Error('no check digit');
}

test('TC-PRV-1: the ID check digit is computed like the Ministry of Interior does', () =>
{
    for (const good of ['000000018', '123456782', '214790719', '214793739', '39337423'])
    {
        assert.equal(israeliIdValid(good), true, good);
    }
    for (const bad of ['123456789', '999999999', '000000000', '214790718', '1234', '1234567890', '12a456789', '', null])
    {
        assert.equal(israeliIdValid(bad), false, String(bad));
    }
});

test('TC-PRV-2: a number after a Hebrew ID label is taken out, whatever its check digit; the label stays', () =>
{
    const cases = [
        ['ת"ז 123456789', 'ת"ז [ID]'],
        ['ת״ז: 12345678', 'ת״ז: [ID]'],
        ['ת.ז. 987654321', 'ת.ז. [ID]'],
        ['תעודת זהות - 111111111', 'תעודת זהות - [ID]'],
        ['מספר סטודנט 20001234', 'מספר סטודנט [ID]'],
        ['ות"ז 12345', 'ות"ז [ID]']
    ];
    for (const [text, clean] of cases)
    {
        const r = stripPersonal(text, null);
        assert.equal(r.text, clean, text);
        assert.equal(r.removed.ids, 1, text);
    }
});

test('TC-PRV-3: English ID labels as students write them; "id" in code is left alone', () =>
{
    assert.equal(stripPersonal('ID: 12345678', null).text, 'ID: [ID]');
    assert.equal(stripPersonal('I.D. 7654321', null).text, 'I.D. [ID]');
    assert.equal(stripPersonal('Student ID #987654321', null).text, 'Student ID #[ID]');
    assert.equal(stripPersonal('id number 55555', null).text, 'id number [ID]');
    for (const code of ['const o = { id: 55555 };', 'int id = 12345;', 'USER_ID: 123456', 'row.id - 77777', 'void(ID)'])
    {
        assert.equal(stripPersonal(code, null).text, code, code);
    }
});

test('TC-PRV-4: nine digits that pass the check digit are taken out anywhere; other numbers stay', () =>
{
    const id = withCheck('21479071');
    assert.equal(stripPersonal('submitted by ' + id + '.', null).text, 'submitted by [ID].');
    assert.equal(stripPersonal('pair: ' + id.slice(0, 8) + '-' + id[8], null).text, 'pair: [ID]', 'written with a dash');
    for (const code of ['int x = 123456789;', 'long m = 1000000007L;', 'big = 2147483647', 'v' + id, id + '0'])
    {
        assert.equal(stripPersonal(code, null).text, code, code);
    }
});

test('TC-PRV-5: e-mails and Israeli phone numbers are taken out', () =>
{
    const r = stripPersonal('mail me: noam.o@campus.ac.il or 050-1234567, +972 52 765 4321, 03-6408000, 0541112233', null);
    assert.equal(r.text, 'mail me: [EMAIL] or [PHONE], [PHONE], [PHONE], [PHONE]');
    assert.deepEqual(r.removed, { ids: 0, emails: 1, phones: 4, names: 0 });
    assert.equal(stripPersonal('@Override public void run()', null).text, '@Override public void run()', 'a Java annotation is not an e-mail');
});

test('TC-PRV-6: the student\'s own name goes, as a whole word, as written; code words stay', () =>
{
    const r = stripPersonal('// Author: Dana Levi\n// dana.levi wrote Math.max and Levitate()', ME);
    assert.equal(r.text, '// Author: [NAME] [NAME]\n// [NAME] wrote Math.max and Levitate()');
    assert.equal(r.removed.names, 3);
    const short = stripPersonal('Al wrote it, al dente', { name: 'Al Bo', email: '' });
    assert.equal(short.text, 'Al wrote it, al dente', 'words shorter than ' + PRIVACY.MIN_NAME + ' letters are left');
    assert.equal(stripPersonal('by dana@demo and Dana@Demo', { name: '', email: 'dana@demo' }).text, 'by [EMAIL] and [EMAIL]',
        'my own address goes whatever its shape');
    const hebrew = stripPersonal('נכתב ע"י דנה לוי ודנה', { name: 'דנה לוי' });
    assert.equal(hebrew.text, 'נכתב ע"י [NAME] [NAME] ודנה', 'a Hebrew name too; a word that only contains it stays');
});

test('TC-PRV-7: what was taken out is counted; empty input is safe', () =>
{
    const a = stripPersonal('ID: 12345678, dana.levi@gmail.com', ME).removed;
    const b = stripPersonal('ת"ז 214790719 Dana', ME).removed;
    assert.deepEqual(addRemoved([a, b]), { ids: 2, emails: 1, phones: 0, names: 1 });
    assert.equal(removedCount(addRemoved([a, b])), 4);
    assert.equal(removedCount(null), 0);
    for (const nothing of ['', null, undefined])
    {
        assert.deepEqual(stripPersonal(nothing, ME), { text: '', removed: { ids: 0, emails: 0, phones: 0, names: 0 } });
    }
});

test('TC-PRV-8: no valid ID survives, in 300 random texts around random code', () =>
{
    let seed = 7;
    const rnd = (n) =>
    {
        seed = (seed * 1103515245 + 12345) % 2147483648;
        return seed % n;
    };
    const glue = [' ', '\n', ', ', ' (', ') ', ': ', '\t', ' ת"ז ', ' ID ', ' | '];
    for (let i = 0; i < 300; i++)
    {
        const ids = [];
        let text = 'class Ex2 { int n = ' + rnd(1000) + '; }';
        for (let k = 0; k < 3; k++)
        {
            const id = withCheck(String(rnd(100000000)).padStart(8, '0'));
            ids.push(id);
            text += glue[rnd(glue.length)] + id + glue[rnd(glue.length)] + 'x' + rnd(99);
        }
        const out = stripPersonal(text, ME).text;
        for (const id of ids)
        {
            assert.ok(!out.includes(id), 'ID ' + id + ' left in: ' + out);
        }
    }
});
