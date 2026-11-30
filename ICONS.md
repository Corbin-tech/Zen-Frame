# Icons

The set lives in `src/lib/icons.ts` and is drawn by `src/components/Icon.astro`.

## Origin

The Ensō style, chosen over a plain closed line and a tinted "ink wash" variant. It carries the logo mark (an open circle with a dot in its gap, `src/lib/favicon.ts`) into the icons. Weight, round ends and corner softness come from the UI: Inter at medium weight, `rounded-lg` controls, a flat surface with one accent.

## Rules

- **Canvas:** `viewBox="0 0 16 16"`. Stroke centers stay within 2 to 14, so ink stays within 1.25 to 14.75. Most icons sit inside 2.5 to 13.5; round and pointed forms (clock, done, gear, star, moon, shield) use the outer band so they match the squarer icons in optical size. The sun's rays are the one exception, reaching 1 to 15. Hand-placed coordinates snap to 0.25; computed ones (arc ends, star, gear, diagonal rays) are rounded to 0.01.
- **View:** straight on.
- **Construction:** stroked paths. Only `play` and `pause` are solid (`solid` in the data): filled and stroked, so their corners match the line ends.
- **Weight:** 1.5, uniform. Set once on the `<svg>`.
- **Ends and corners:** round caps and round joins. Frames (calendar, board, tasks, stack) have corner radius 2; small tiles have radius 1.
- **Line quality:** exact geometry.
- **Tones:** one color, `currentColor`.
- **Negative space:** details are drawn lines or dots, never cut-outs. Gaps between strokes are at least 1 unit. A dot may sit as close as 0.35 to the stroke it belongs with (the warning mark under its stem, the bell's clapper), where the pair should read as one mark.
- **Signature, round forms:** a full circle of radius 4.5 or more (clock, done, search lens) is left open at the top right, from 20° to 70° clockwise from the top (25° to 70° for the smaller lens), with one dot of radius 0.9 in the gap at 45°, 0.5 outside the circle's radius. Smaller circles (the sun's disc) stay closed.
- **Signature, other forms:** where an icon has one small detail, that detail is a dot instead of a line or ring: radius 1.1 inside a body or standing alone, 0.9 when it sits beside a line (bell clapper, warning mark, list bullets, moon and sun). A dot standing in for a missing part sits at the top right (dashboard tile, sparkle, moon star, the sun's top-right ray, chart end point). Plain glyphs (chevrons, plus, close, check, swap, sort) have no dot. Never add a dot that stands for nothing.
- **Detail:** at most three elements plus the dot.
- **Fill:** closed outlines are `body` paths with no `fill` attribute, so a `fill-current` class on the icon fills them (bookmark and star when selected). Open strokes are `line` paths with `fill="none"`.

## Pipeline

Arc end points are computed, not typed by hand. Angles are clockwise from the top.

```py
import math
def pt(cx, cy, r, deg):
    a = math.radians(deg)
    return (round(cx + r * math.sin(a), 2), round(cy - r * math.cos(a), 2))
def enso(cx, cy, r, a0=20, a1=70):   # the open circle
    s, e = pt(cx, cy, r, a1), pt(cx, cy, r, a0)
    return f'M{s[0]} {s[1]}A{r} {r} 0 1 1 {e[0]} {e[1]}'
def enso_dot(cx, cy, r):              # its dot, radius 0.9
    return pt(cx, cy, r + .5, 45)
```

The star is ten points alternating radius 6.1 and 2.9 around (8, 8.5). The gear is six teeth: outer radius 6.1, inner 4.5, each tooth and each valley 26° wide.

## Sizes

Shown at 12 to 20 px, mostly 16; one drawing serves all of them. Gaps are tested at 16. The check, star and quote also appear at 24 to 32 px with the same drawing.

## Decisions

- Every icon uses weight 1.5. The old icons used heavier strokes for some plus, check and chevron glyphs; that is dropped on purpose.
- The pinned-note marker is the filled `bookmark`, the same object as the pin toggle. It used to be a separate pushpin.
- The moon is an outline with a star dot in both places it appears. It used to be solid in the theme toggle and outlined on the dashboard.
- The rating stars are the `star` with `fill-current`.
- `repeat` is the open circle with an arrowhead closing the gap, so it has no dot.
- `board` has one divider and a dot. Two dividers closed up at 16 px.
- `tasks` holds a check. A dot and lines read as a face.
- The slider knobs are dots of radius 1.75. At 1.1 they merged with their tracks at 16 px and the icon read as two dashed lines.
- The gear's hub is a dot, not a ring: a ring closes up at 16 px.
- The logo, favicon, PNG app icons, timer rings and backdrop art are not part of the set.

## Neighbors

Render new icons beside `clock`, `calendar` and `trash`.
