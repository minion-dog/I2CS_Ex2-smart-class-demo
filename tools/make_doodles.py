"""Builds web/css/doodles.svg (run: python3 tools/make_doodles.py web/css/doodles.svg): a seamless tile of small line drawings about code and class
(our own drawings, for the wallpaper behind the cards; Noam's idea, 30 Nov 2026).

Maor, 30 Nov: "too evenly spaced, and evenly sized". So the drawings are scattered like a chat
app's wallpaper: different sizes and angles, uneven gaps, small marks in between. The tile is
seamless: positions are chosen on a torus (distances wrap around the edges), and a drawing that
crosses an edge is drawn again on the opposite side. The tile is large (860 px), so a screen
shows about one of it and the repeat is hard to see.
"""
import math
import random
import sys

TILE = 860

ICONS = {
    'laptop': '<rect x="-11" y="-10" width="22" height="14" rx="2"/><path d="M-15 7h30l-2 3h-26z M-7-6h6 M-7-3h10 M-7 0h4"/>',
    'tag': '<path d="M-6-8-13 0l7 8 M6-8l7 8-7 8 M3-11-3 11"/>',
    'braces': '<path d="M-5-11c-4 0-4 3-4 6s-1 4-3 5c2 1 3 2 3 5s0 6 4 6 M5-11c4 0 4 3 4 6s1 4 3 5c-2 1-3 2-3 5s0 6-4 6"/>',
    'gear': '<circle r="4.5"/><circle r="8.5"/><path d="M0-8.5v-4 M0 8.5v4 M-8.5 0h-4 M8.5 0h4 M6-6l2.8-2.8 M-6 6l-2.8 2.8 M6 6l2.8 2.8 M-6-6l-2.8-2.8"/>',
    'bulb': '<path d="M-6 3c-4-4-4-15 6-15s10 11 6 15v3h-12z M-5 9h10 M-3 12h6 M-3 1l3-4 3 4"/>',
    'cup': '<path d="M-10-4h16v8a6 6 0 0 1-6 6h-4a6 6 0 0 1-6-6z M6-2h2a3 3 0 0 1 0 6h-2 M-5-8c-2-2 2-3 0-5 M0-8c-2-2 2-3 0-5"/>',
    'chat': '<rect x="-12" y="-10" width="24" height="15" rx="4"/><path d="M-6 5-9 11l7-6"/><circle cx="-5" cy="-2.5" r="1.1" class="f"/><circle cy="-2.5" r="1.1" class="f"/><circle cx="5" cy="-2.5" r="1.1" class="f"/>',
    'db': '<ellipse cy="-8" rx="9" ry="3.5"/><path d="M-9-8v16a9 3.5 0 0 0 18 0v-16 M-9 0a9 3.5 0 0 0 18 0"/>',
    'mouse': '<rect x="-7" y="-5" width="14" height="18" rx="7"/><path d="M0-5v6 M0-5c0-4 5-4 5-8"/>',
    'pencil': '<g transform="rotate(40)"><rect x="-3" y="-13" width="6" height="19"/><path d="M-3 6 0 12l3-6 M-3-9h6"/></g>',
    'clock': '<circle r="10"/><path d="M0-6v6l4 3"/>',
    'phone': '<rect x="-7" y="-12" width="14" height="24" rx="3"/><path d="M-2-9h4 M-4-2l3 2-3 2 M1 3h4"/>',
    'term': '<rect x="-13" y="-10" width="26" height="20" rx="2"/><path d="M-13-5h26 M-9 0l3 2.5-3 2.5 M-2 5h6"/>',
    'qmark': '<path d="M-5-6c0-6 10-6 10 0 0 4-5 4-5 9"/><circle cy="8" r="1.3" class="f"/>',
    'bug': '<ellipse cy="2" rx="6" ry="8"/><circle cy="-9" r="3"/><path d="M0-6v16 M-6-2l-5-3 M-6 3h-6 M-6 7l-5 3 M6-2l5-3 M6 3h6 M6 7l5 3 M-2-11l-3-3 M2-11l3-3"/>',
    'book': '<rect x="-9" y="-11" width="18" height="23" rx="2"/><path d="M-5-14v5 M0-14v5 M5-14v5 M-5-4h10 M-5 0h10 M-5 4h7"/>',
    'cap': '<path d="M-14-3 0-10l14 7L0 4z M-8 0v6c4 3 12 3 16 0v-6 M14-3v8"/>',
    'qr': '<rect x="-11" y="-11" width="8" height="8"/><rect x="3" y="-11" width="8" height="8"/><rect x="-11" y="3" width="8" height="8"/><path d="M4 4h3v3h-3z M8 8h3v3h-3z M4 9h2 M9 4h2"/>',
    'rocket': '<path d="M0-13c6 5 6 15 3 20h-6c-3-5-3-15 3-20z M-3 3l-5 5v3l5-3 M3 3l5 5v3l-5-3 M-2 9l2 4 2-4"/><circle cy="-4" r="2.5"/>',
    'cal': '<rect x="-11" y="-8" width="22" height="20" rx="2"/><path d="M-11-2h22 M-5-11v5 M5-11v5 M-4 5l3 3 6-6"/>',
    'check': '<circle r="10"/><path d="M-5 0l3.5 3.5 6.5-7"/>',
    'cloud': '<path d="M-9 6h17a5 5 0 0 0 0-10 7 7 0 0 0-13-2 5 5 0 0 0-4 12z"/>',
    'hash': '<path d="M-4-10-7 10 M4-10 1 10 M-10-4h17 M-11 4h17"/>',
    'atom': '<ellipse rx="12" ry="4.5"/><ellipse rx="12" ry="4.5" transform="rotate(60)"/><ellipse rx="12" ry="4.5" transform="rotate(-60)"/><circle r="1.6" class="f"/>',
    'js': '<text class="t" x="0" y="4.5" text-anchor="middle">JS</text>',
    'py': '<text class="t" x="0" y="4.5" text-anchor="middle">PY</text>',
    'cpp': '<text class="t" x="0" y="4.5" text-anchor="middle">C++</text>',
    'sql': '<text class="t" x="0" y="4.5" text-anchor="middle">SQL</text>',
    'bin': '<text class="t" x="0" y="4.5" text-anchor="middle">101</text>',
}
FILLERS = {
    'spark': '<path d="M0-6 1.5-1.5 6 0 1.5 1.5 0 6-1.5 1.5-6 0-1.5-1.5z"/>',
    'plus': '<path d="M-4 0h8 M0-4v8"/>',
    'dots': '<circle cx="-5" r="1.2" class="f"/><circle r="1.2" class="f"/><circle cx="5" r="1.2" class="f"/>',
    'ring': '<circle r="3"/>',
    'dot': '<circle r="1.6" class="f"/>',
    'wave': '<path d="M-7 0c2-3 3.5-3 5 0s3 3 5 0 3-3 4 0"/>',
}
ICON_R = 15        # the drawings are about 30 px across at scale 1
FILLER_R = 6


def torus_gap(a, b):
    """Distance between two points on the tile, wrapping around its edges."""
    dx = abs(a[0] - b[0])
    dy = abs(a[1] - b[1])
    return math.hypot(min(dx, TILE - dx), min(dy, TILE - dy))


def place(rnd, placed, kind, count, scales, gaps, tries=4000):
    """Throws darts: a spot is taken when it keeps a gap (its own random one) from the others."""
    made = 0
    for _ in range(tries):
        if made == count:
            break
        x, y = rnd.uniform(0, TILE), rnd.uniform(0, TILE)
        scale = rnd.uniform(*scales)
        r = (ICON_R if kind == 'icon' else FILLER_R) * scale
        gap = rnd.uniform(*gaps)
        if all(torus_gap((x, y), (p['x'], p['y'])) >= r + p['r'] + gap for p in placed):
            placed.append({'x': x, 'y': y, 'r': r, 's': scale, 'kind': kind})
            made += 1
    return made


def main(out):
    """Places the drawings on one tile and writes it to out."""
    rnd = random.Random(301126)
    placed = []
    # big ones first, then smaller ones in the room left, then small marks in the gaps
    place(rnd, placed, 'icon', 32, (1.15, 1.45), (10, 34), tries=9000)
    place(rnd, placed, 'icon', 52, (0.8, 1.1), (8, 30), tries=9000)
    place(rnd, placed, 'icon', 42, (0.55, 0.78), (6, 22), tries=9000)
    place(rnd, placed, 'filler', 110, (0.6, 1.2), (5, 18), tries=12000)
    names = list(ICONS)
    fill_names = list(FILLERS)
    rnd.shuffle(names)
    parts = []
    k = 0
    for p in placed:
        if p['kind'] == 'icon':
            body = ICONS[names[k % len(names)]]
            k += 1
            angle = rnd.uniform(-28, 28)
        else:
            body = FILLERS[rnd.choice(fill_names)]
            angle = rnd.uniform(0, 90)
        reach = p['r'] * 1.45            # a turned drawing reaches a little further than its circle
        for dx in (-TILE, 0, TILE):
            for dy in (-TILE, 0, TILE):
                x, y = p['x'] + dx, p['y'] + dy
                if x + reach < 0 or x - reach > TILE or y + reach < 0 or y - reach > TILE:
                    continue
                parts.append(f'<g transform="translate({x:.1f} {y:.1f}) rotate({angle:.0f}) scale({p["s"]:.2f})">{body}</g>')
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" width="{TILE}" height="{TILE}" viewBox="0 0 {TILE} {TILE}">'
           '<style>g{fill:none;stroke:#000;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}'
           'g *{vector-effect:non-scaling-stroke}'
           '.f{fill:#000;stroke:none}.t{fill:#000;stroke:none;font:700 11px ui-monospace,Menlo,Consolas,monospace}</style>'
           + ''.join(parts) + '</svg>\n')
    with open(out, 'w', encoding='utf-8') as f:
        f.write(svg)
    icons = sum(1 for p in placed if p['kind'] == 'icon')
    print(len(svg), 'bytes,', icons, 'drawings,', len(placed) - icons, 'marks,', len(parts), 'pieces drawn')


if __name__ == '__main__':
    main(sys.argv[1])
