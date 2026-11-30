// =====================================================================
//  ticket-view.js - draws the live ticket of a lesson (decision 62)
// =====================================================================
// The same drawing on the student's phone (under his attendance, once he is registered in the
// open lesson) and on the lecturer's board ("Ticket check"): the lesson's colour behind stripes
// that move, its shape, its name in words, and a clock that runs. See core/ticket.js.

import { lessonTicket, ticketClock, TICKET } from '../core/ticket.js';
import { t } from './i18n.js';

/** The eight shapes, drawn in a 24 x 24 box. */
const SHAPE_PATHS = Object.freeze({
    circle: 'M21 12a9 9 0 1 1-18 0a9 9 0 1 1 18 0Z',
    triangle: 'M12 3 22 20.5H2Z',
    square: 'M4 4h16v16H4Z',
    star: 'M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6-4.9-4.6 6.6-.8Z',
    diamond: 'M12 2 22 12 12 22 2 12Z',
    hexagon: 'M7 3.3h10l5 8.7-5 8.7H7l-5-8.7Z',
    plus: 'M9 3h6v6h6v6h-6v6H9v-6H3V9h6Z',
    heart: 'M12 21s-8.5-5.3-8.5-11.2A4.6 4.6 0 0 1 12 7.1a4.6 4.6 0 0 1 8.5 2.7C20.5 15.7 12 21 12 21Z'
});

/** The stripes: light ones on a dark colour, dark ones on a light colour. */
const STRIPE = Object.freeze({ ON_DARK: 'rgba(255, 255, 255, .22)', ON_LIGHT: 'rgba(0, 0, 0, .13)' });

/**
 * A ticket's name in the page's language: "Orange star", "כוכב כתום".
 * @param {{colour:{key:string}, shape:string}} ticket - from lessonTicket
 * @returns {string} its name
 */
export function ticketName(ticket)
{
    const word = (key) => t('tk' + key.charAt(0).toUpperCase() + key.slice(1));
    return t('tkName').replace('{colour}', word(ticket.colour.key)).replace('{shape}', word(ticket.shape));
}

/**
 * Draws the live ticket of a lesson and starts its clock.
 * @param {{box:HTMLElement, mark:SVGPathElement, clock:HTMLElement, name:HTMLElement}} parts - the ticket's
 *        box (gets the colour), the path of its shape, the clock, the line with its name
 * @param {string} sessionId - the lesson
 * @param {string} line - the name line, with {name} where the ticket's name goes
 * @returns {function():void} stops the clock
 */
export function showTicket(parts, sessionId, line)
{
    const ticket = lessonTicket(sessionId);
    const box = parts.box;
    box.style.setProperty('--pass', ticket.colour.hex);
    box.style.setProperty('--pass-ink', ticket.colour.ink);
    box.style.setProperty('--pass-stripe', ticket.colour.ink === '#ffffff' ? STRIPE.ON_DARK : STRIPE.ON_LIGHT);
    box.dataset.colour = ticket.colour.key;
    box.dataset.shape = ticket.shape;
    parts.mark.setAttribute('d', SHAPE_PATHS[ticket.shape]);
    parts.name.textContent = line.replace('{name}', ticketName(ticket));
    const tick = () =>
    {
        const now = ticketClock(new Date());
        if (parts.clock.textContent !== now)
        {
            parts.clock.textContent = now;
        }
    };
    tick();
    const timer = setInterval(tick, TICKET.TICK_MS);
    return () => clearInterval(timer);
}
