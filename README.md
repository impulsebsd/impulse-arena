# Impulse Arena

A fast first-person arena shooter for the browser. Survive escalating waves in three kiln-night maps, with three weapons, readable enemies, and a boss every fifth wave.

Part of the [Impulse arcade](https://impulsebsd.github.io/). The live build is served at [https://impulsebsd.github.io/impulse-arena/](https://impulsebsd.github.io/impulse-arena/).

## Play locally

```bash
npm install
npm run dev
```

Open the printed URL. The app is mounted at `/impulse-arena/`.

```bash
npm run build
npm run preview
```

## Controls

Desktop: click to capture the mouse, WASD to move, mouse to aim and fire, Shift to dash, Space to jump, 1–3 or the wheel to swap weapons, R to reload, Esc or P to pause.

Touch: left stick to move, drag the right side to look, and the Fire, Jump, Dash, and Swap buttons. Auto-fire on target can be turned off in settings. Portrait and landscape both work, including safe areas.

A gamepad uses the left stick to move, the right stick to look, the right trigger to fire, A to jump, B to dash, and the bumpers to swap.

## Arena

Three maps: Crucible, Flue, and Cooling Yard. Weapons are Rivet (carbine), Cinder (scatter), and Lance (splashing bolt). Skitters lunge, casters telegraph a shot, bulwarks keep a frontal shield and slam, and the Kiln Warden arrives every fifth wave.

Health, ammunition, and timed power-ups drop between waves. Score and combo are kept locally, with settings for sensitivity, invert, quality, volume, and music.

Arenas, weapons, interface, and sound are original. The Skitter is an original model built in Blender. The caster, bulwark, and Kiln Warden are rigged CC0 characters: a Kay Lousberg skeleton mage and warrior, and a Quaternius dragon. See [CREDITS.md](CREDITS.md).

## Checks

`npm run test:smoke` builds the site and runs a headless Playwright pass: title, settings, a skipped drill, movement, firing, pause, and a phone-sized landscape layout. Pull requests run that check. Pushes to `main` also deploy `dist/` with GitHub Pages.
