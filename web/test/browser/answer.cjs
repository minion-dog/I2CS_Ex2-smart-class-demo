// =====================================================================
//  answer.cjs - the browser suites answer the pages' "are you sure?" questions
// =====================================================================
// The pages ask before an action that cannot be taken back in a box of their own
// (ask() in web/js/ui/dom.js), not with the browser's pop-up: some browsers block that
// pop-up and answer "no" by themselves (found 29 Nov 2026 in the Claude app's browser pane).
// In the suites every such question is answered "yes", as a person would, unless a test
// sets window.__askByHand = true to answer it itself (to check "Cancel", for example).

/** Runs in every page of the context, before the page's own scripts. */
function answerYes()
{
    new MutationObserver((changes) =>
    {
        for (const change of changes)
        {
            for (const node of change.addedNodes)
            {
                if (node.nodeType === 1 && node.matches('dialog.ask') && !window.__askByHand)
                {
                    setTimeout(() =>
                    {
                        const yes = node.querySelector('.ask-yes');
                        if (yes && node.isConnected)
                        {
                            yes.click();
                        }
                    }, 50);
                }
            }
        }
    }).observe(document, { childList: true, subtree: true });
}

/**
 * Makes every page of a browser context answer the pages' questions "yes".
 * @param {import('playwright').BrowserContext} ctx - the context
 * @returns {Promise<void>}
 */
async function answerQuestions(ctx)
{
    await ctx.addInitScript(answerYes);
}

module.exports = { answerQuestions };
