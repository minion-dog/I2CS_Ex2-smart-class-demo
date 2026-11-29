// =====================================================================
//  update.js - after an update of the site, a page never stays mixed
// =====================================================================
// WHY: GitHub lets a browser keep each file for 10 minutes without asking again.
// Right after we published a new version (29 Nov 2026), a browser that still held
// some files of the old one mixed the two, and the buttons of the pages stopped
// working. Three things fix it together:
//   1. the service worker (sw.js) asks the server about every file on every load;
//   2. a new service worker takes over at once (it does not wait for tabs to close);
//   3. this script loads the page again, once, when a new service worker takes over
//      a page that was open, or a page whose scripts stopped with an error.
// Loaded first by all three pages (and by js/ui/page.js when an old page did not).
(function ()
{
    window.scUpdate = true;
    if (!('serviceWorker' in navigator) || location.protocol !== 'https:')
    {
        return;         // a service worker needs https (the local server sends "no-cache" itself)
    }
    var RELOAD_KEY = 'sc-update-reload';
    var RELOAD_GAP_MS = 60000;          // at most one automatic reload a minute: never a loop
    var STARTUP_MS = 30000;             // a mixed page fails while it starts, not later
    var hadOne = navigator.serviceWorker.controller !== null;
    var failed = false;                 // a script of this page stopped with an error

    /** Loads the page again, unless that was just done. */
    function again()
    {
        var last = 0;
        try
        {
            last = Number(sessionStorage.getItem(RELOAD_KEY)) || 0;
            if (Date.now() - last < RELOAD_GAP_MS)
            {
                return;
            }
            sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
        }
        catch (e)
        {
            // storage blocked: the reload below still happens once per take-over
        }
        location.reload();
    }

    window.addEventListener('error', function ()
    {
        if (performance.now() > STARTUP_MS)
        {
            return;
        }
        failed = true;
        // this page got its files before a service worker was in charge; now one is
        if (!hadOne && navigator.serviceWorker.controller)
        {
            again();
        }
    });
    navigator.serviceWorker.addEventListener('controllerchange', function ()
    {
        // a first visit only gains a service worker: nothing to load again, unless the page is broken
        if (hadOne || failed)
        {
            again();
        }
    });
    navigator.serviceWorker.register('sw.js').catch(function () {});
}());
