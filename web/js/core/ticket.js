// =====================================================================
//  ticket.js - the live ticket of a lesson (decision 62)
// =====================================================================
// A registered student's phone shows a live ticket for the open lesson: the lesson's colour
// and shape, a clock that runs, and stripes that move. Every phone in the lesson shows the
// same colour and shape; another lesson has others. The lecturer can put the same colour and
// shape on the board ("Ticket check") and the class holds up its phones: a screenshot stands
// still, and one from another lesson has another colour. The idea comes from tickets on a
// phone in public transport, which an inspector checks by their moving picture and the colour
// of the day. Both sides work the ticket out from the lesson's id alone: nothing is stored,
// and the check is by eye.

/**
 * Eight colours that are far apart, each with the colour of the writing on it (contrast of
 * at least 4.5:1, WCAG AA), and eight shapes: 64 tickets. The shape and the colour's name
 * are there too, so that nobody depends on telling colours apart.
 */
export const TICKET = Object.freeze({
    COLOURS: Object.freeze([
        Object.freeze({ key: 'red', hex: '#c62828', ink: '#ffffff' }),
        Object.freeze({ key: 'orange', hex: '#ef6c00', ink: '#000000' }),
        Object.freeze({ key: 'yellow', hex: '#fdd835', ink: '#000000' }),
        Object.freeze({ key: 'green', hex: '#2e7d32', ink: '#ffffff' }),
        Object.freeze({ key: 'blue', hex: '#1565c0', ink: '#ffffff' }),
        Object.freeze({ key: 'purple', hex: '#6a1b9a', ink: '#ffffff' }),
        Object.freeze({ key: 'pink', hex: '#f472b6', ink: '#000000' }),
        Object.freeze({ key: 'black', hex: '#212121', ink: '#ffffff' })
    ]),
    SHAPES: Object.freeze(['circle', 'triangle', 'square', 'star', 'diamond', 'hexagon', 'plus', 'heart']),
    TICK_MS: 250            // the clock is looked at four times a second, so its seconds change on time
});

/**
 * Mixes the letters of a text into one 32-bit number (FNV-1a, then a final mix so that every
 * bit depends on every letter): two lessons' ids give unrelated numbers.
 * @param {string} text - any text
 * @returns {number} a number from 0 to 2^32 - 1
 */
function mix(text)
{
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++)
    {
        h ^= text.charCodeAt(i);
        h = Math.imul(h, 0x01000193);
    }
    h ^= h >>> 16;
    h = Math.imul(h, 0x85ebca6b);
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 16;
    return h >>> 0;
}

/**
 * The live ticket of a lesson: the same colour and shape on every phone of that lesson and on
 * the board, worked out from the lesson's id (no new data is stored or sent).
 * @param {string} sessionId - the lesson's id
 * @returns {{colour:{key:string, hex:string, ink:string}, shape:string}} its colour and shape
 */
export function lessonTicket(sessionId)
{
    const h = mix(String(sessionId));
    const colours = TICKET.COLOURS.length;
    return {
        colour: TICKET.COLOURS[h % colours],
        shape: TICKET.SHAPES[Math.floor(h / colours) % TICKET.SHAPES.length]
    };
}

/**
 * The ticket's clock on this device: hours, minutes and seconds (it runs; a screenshot does not).
 * @param {Date} d - now
 * @returns {string} for example "09:05:07"
 */
export function ticketClock(d)
{
    const two = (n) => String(n).padStart(2, '0');
    return two(d.getHours()) + ':' + two(d.getMinutes()) + ':' + two(d.getSeconds());
}
