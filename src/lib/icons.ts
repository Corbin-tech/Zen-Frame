// The Zen Frame icon set, drawn on a 16 x 16 grid. The rules are in ICONS.md at the project root.
// body: closed outlines that take the icon's fill (a selected state). line: open strokes.
// solid: always filled. dots: the ensō dot, as [cx, cy, r].
export interface IconShape {
  body?: string[];
  line?: string[];
  solid?: string[];
  dots?: [number, number, number][];
}

export const ICONS = {
  dashboard: { body: ['M3.5 2.5H5.75a1 1 0 0 1 1 1V6.75a1 1 0 0 1-1 1H3.5a1 1 0 0 1-1-1V3.5a1 1 0 0 1 1-1Z', 'M3.5 10.25H5.75a1 1 0 0 1 1 1V12.5a1 1 0 0 1-1 1H3.5a1 1 0 0 1-1-1V11.25a1 1 0 0 1 1-1Z', 'M10.25 8.25H12.5a1 1 0 0 1 1 1V12.5a1 1 0 0 1-1 1H10.25a1 1 0 0 1-1-1V9.25a1 1 0 0 1 1-1Z'], dots: [[11.4, 4.1, 1.1]] },
  tasks: { body: ['M5 3H11a2 2 0 0 1 2 2V11.5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z'], line: ['M6.25 3.75V2.5h3.5v1.25', 'M5.75 9l1.6 1.6 2.9-3.2'] },
  board: { body: ['M4.5 3H11.5a2 2 0 0 1 2 2V11a2 2 0 0 1-2 2H4.5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z'], line: ['M8 3v10'], dots: [[10.75, 6.25, 0.9]] },
  calendar: { body: ['M4.5 3.5H11.5a2 2 0 0 1 2 2V11.5a2 2 0 0 1-2 2H4.5a2 2 0 0 1-2-2V5.5a2 2 0 0 1 2-2Z'], line: ['M5.5 2v3M10.5 2v3'], dots: [[10.5, 10.25, 1.1]] },
  flag: { body: ['M3.5 3.25h8.75l-1.75 3 1.75 3H3.5Z'], line: ['M3.5 2.5v11.25'] },
  chart: { line: ['M2.5 2.5v9a2 2 0 0 0 2 2h9', 'M5.25 10l2.5-2.75 2 1.75 1.4-1.75'], dots: [[12.6, 4.9, 1.1]] },
  clock: { line: ['M13.64 5.95A6 6 0 1 1 10.05 2.36', 'M8 4.75V8l2.25 1.5'], dots: [[12.6, 3.4, 0.9]] },
  sparkles: { body: ['M7.25 4c.5 3 1.75 4.25 4.75 4.75-3 .5-4.25 1.75-4.75 4.75-.5-3-1.75-4.25-4.75-4.75 3-.5 4.25-1.75 4.75-4.75Z'], dots: [[12.5, 3.5, 1.1]] },
  gear: { body: ['M6.63 2.06L9.37 2.06L9.32 3.7L11.07 4.71L12.46 3.84L13.83 6.22L12.38 6.99L12.38 9.01L13.83 9.78L12.46 12.16L11.07 11.29L9.32 12.3L9.37 13.94L6.63 13.94L6.68 12.3L4.93 11.29L3.54 12.16L2.17 9.78L3.62 9.01L3.62 6.99L2.17 6.22L3.54 3.84L4.93 4.71L6.68 3.7Z'], dots: [[8, 8, 1.1]] },
  plus: { line: ['M8 3v10M3 8h10'] },
  close: { line: ['M4 4l8 8M12 4l-8 8'] },
  check: { line: ['M3 8.5l3.25 3.25L13 4.75'] },
  search: { line: ['M11.23 5.46A4.5 4.5 0 1 1 8.9 2.92', 'M10.25 10.25l3.25 3.25'], dots: [[10.54, 3.46, 0.9]] },
  pencil: { body: ['M3.6 10.1L10.4 3.3a1.63 1.63 0 0 1 2.3 2.3L5.9 12.4 2.75 13.25Z'], line: ['M9 4.7l2.3 2.3'] },
  trash: { body: ['M3.75 4.5l.62 7.62a1.5 1.5 0 0 0 1.5 1.38h4.26a1.5 1.5 0 0 0 1.5-1.38l.62-7.62Z'], line: ['M2.5 4.5h11M6 4.5v-1a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v1'], dots: [[8, 9, 1.1]] },
  bookmark: { body: ['M4.75 2.5h6.5a1 1 0 0 1 1 1v10L8 11l-4.25 2.5v-10a1 1 0 0 1 1-1Z'] },
  star: { body: ['M8.0 2.4L9.7 6.15L13.8 6.61L10.76 9.4L11.59 13.44L8.0 11.4L4.41 13.44L5.24 9.4L2.2 6.61L6.3 6.15Z'] },
  repeat: { line: ['M13.42 8.96A5.5 5.5 0 1 1 12.51 4.85', 'M12.5 2.5v2.35H10'] },
  swap: { line: ['M3 5.5h10M10.5 3L13 5.5 10.5 8', 'M13 10.5H3M5.5 8L3 10.5 5.5 13'] },
  sort: { line: ['M2.5 4h8M2.5 8h5M2.5 12h3', 'M11.5 7.5V13M9.25 10.75L11.5 13l2.25-2.25'] },
  sliders: { line: ['M2.5 5h4M13.5 5h0M2.5 11h0M9.5 11h4'], dots: [[10, 5, 1.75], [6, 11, 1.75]] },
  play: { solid: ['M5.5 4v8L12 8Z'] },
  pause: { solid: ['M5 4h1.5v8H5ZM9.5 4H11v8H9.5Z'] },
  "chevron-down": { line: ['M3.5 6L8 10.5 12.5 6'] },
  "chevron-up": { line: ['M3.5 10L8 5.5l4.5 4.5'] },
  "chevron-left": { line: ['M10 3.5L5.5 8l4.5 4.5'] },
  "chevron-right": { line: ['M6 3.5L10.5 8 6 12.5'] },
  "chevrons-left": { line: ['M7.5 4l-4 4 4 4M12.5 4l-4 4 4 4'] },
  "chevrons-right": { line: ['M3.5 4l4 4-4 4M8.5 4l4 4-4 4'] },
  grip: { line: ['M3 6h10M3 10h10'] },
  "more-vertical": { dots: [[8, 3.5, 1.1], [8, 8, 1.1], [8, 12.5, 1.1]] },
  "more-horizontal": { dots: [[3.5, 8, 1.1], [8, 8, 1.1], [12.5, 8, 1.1]] },
  bell: { body: ['M8 2.5a4 4 0 0 0-4 4v2.25l-1.25 2.5h10.5L12 8.75V6.5a4 4 0 0 0-4-4Z'], dots: [[8, 13.35, 0.9]] },
  warning: { body: ['M8 3l5.5 9.75h-11Z'], line: ['M8 6.75v2'], dots: [[8, 10.75, 0.9]] },
  moon: { body: ['M13 9.4A5.5 5.5 0 1 1 6.6 3a4.75 4.75 0 0 0 6.4 6.4Z'], dots: [[11.75, 3.9, 0.9]] },
  sun: { body: ['M10.75 8a2.75 2.75 0 1 1-5.5 0a2.75 2.75 0 0 1 5.5 0Z'], line: ['M8 1.75V3M8 13v1.25M1.75 8H3M13 8h1.25M3.58 3.58l.88.88M11.54 11.54l.88.88M4.46 11.54l-.88.88'], dots: [[11.96, 4.04, 0.9]] },
  quote: { line: ['M3.25 10.25C3.25 7.5 4.25 5.75 6.25 4.75M9.25 10.25c0-2.75 1-4.5 3-5.5'], dots: [[5, 10.5, 1.75], [11, 10.5, 1.75]] },
  stack: { body: ['M4.5 8H11.5a2 2 0 0 1 2 2V11.5a2 2 0 0 1-2 2H4.5a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2Z'], line: ['M4.25 5.25h7.5M6 2.5h4'] },
  done: { line: ['M13.64 5.95A6 6 0 1 1 10.05 2.36', 'M5.25 8.25L7.1 10.1l3.4-3.7'], dots: [[12.6, 3.4, 0.9]] },
} satisfies Record<string, IconShape>;

export type IconName = keyof typeof ICONS;
