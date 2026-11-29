// =====================================================================
//  make_qr.cjs - the plain QR picture to the repository (for the slides)
// =====================================================================
// A normal QR (not the flickering one), as an SVG file in docs/qr.
// The QR to the live site was made earlier and is kept as it is.
// Run:  node tools/make_qr.cjs

const fs = require('fs');
const path = require('path');
const qrcode = require('../web/vendor/qrcode.js');

const OUT = path.join(__dirname, '..', 'docs', 'qr');
const QUIET = 4;                       // empty squares around the code (the standard asks for 4)
const LINKS = {
    'smartclass-repo-qr': 'https://github.com/minion-dog/I2CS_Ex2-smart-class-demo'
};

/**
 * A QR code as an SVG picture: one square unit per module, black on white.
 * @param {string} text - what the code holds
 * @returns {string} the SVG file's text
 */
function qrSvg(text)
{
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount();
    const side = n + 2 * QUIET;
    let d = '';
    for (let r = 0; r < n; r++)
    {
        for (let c = 0; c < n; c++)
        {
            if (qr.isDark(r, c))
            {
                d += 'M' + (c + QUIET) + ',' + (r + QUIET) + 'h1v1h-1z';
            }
        }
    }
    return '<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + side + ' ' + side
        + '" width="' + side + 'mm" height="' + side + 'mm"><rect width="' + side + '" height="' + side + '" fill="#fff"/><path d="' + d + '"/></svg>\n';
}

for (const [name, link] of Object.entries(LINKS))
{
    fs.writeFileSync(path.join(OUT, name + '.svg'), qrSvg(link));
    console.log(name + '.svg  ->  ' + link);
}
