# Zen Frame

A calmer way from intention to action. Zen Frame is a local-first personal workspace for planning the day, choosing the next small step, and focusing without pressure.

<img src="public/favicon.svg" alt="Zen Frame ensō mark" width="64" align="right" />

- **Today:** a customizable overview, Daily Big 3, schedule, deadlines, and close-the-day reflection.
- **Library:** clustered tasks, a Kanban board, goals, notes, wins, and insights.
- **Focus:** Pomodoro-style sessions, gentle breathing starts, and a distraction-free Next step view.
- **Private by design:** a static Astro app with data in browser storage, no accounts, and a self-only CSP.
- **Personal:** light and dark themes, accents, typefaces, text sizes, timer faces, navigation layouts, and ambient scenes.

## Screenshots

| Overview | Schedule |
| --- | --- |
| [![Zen Frame overview in light mode](docs/readme/overview-light.webp)](docs/readme/overview-light.webp) | [![Zen Frame schedule in light mode](docs/readme/schedule-light.webp)](docs/readme/schedule-light.webp) |

| Board | Next step |
| --- | --- |
| [![Zen Frame board in dark mode](docs/readme/board-dark.webp)](docs/readme/board-dark.webp) | [![Zen Frame Next step in dark mode](docs/readme/focus-dark.webp)](docs/readme/focus-dark.webp) |

## Koke

Koke is Zen Frame's quiet mossy river-stone companion. The production idle sprite below is a four-frame transparent PNG sheet; its timing metadata lives in [`public/mascot/koke-atlas.json`](public/mascot/koke-atlas.json).

<img src="public/mascot/koke-idle-sheet.png" alt="Koke idle sprite sheet" width="576" />

## Develop

Requires Node.js 22.23.4 or newer.

```sh
npm ci
npm run dev
```

Useful checks:

```sh
npm run type-check
npm run build
npm run test
npm run test:e2e
```

`npm run build` writes the static site to `dist/`. `npm run preview` serves the production build locally; `npm start` uses the small security-header static server in `server.mjs`.
