# robertderose.github.io

My project portfolio and résumé. The build produces a static site in `dist/`.
The browser uses JavaScript to assemble project panels, navigate the landing page,
reveal the email address and download a personalized PDF. If project navigation
fails to load, the introduction and résumé link remain available without the
long scrolling layout.

## Build and preview

Install [mise](https://mise.jdx.dev/), Google Chrome and, for the preview server,
Python 3. Run the following commands from the repository root. Mise installs the
locked Node.js 22 version and runs `npm ci` when dependencies need refreshing.

```sh
mise install
mise run site:build
mise run site:serve
```

Open [localhost:8000](http://localhost:8000) for the preview. Set `PORT` to
change the port. The PDF build and tests use Playwright with the installed
`chrome` channel. Set `CHROME_CHANNEL` to select another installed compatible
channel. Serve `dist/` over HTTP so the browser can load its JavaScript modules.

## Contact details and PDFs

Keep contact details out of the tracked résumé. For a local build, create
`private/contact.json` in the ignored `private/` directory.

```json
{
  "basics": {
    "email": "person@example.test",
    "phone": "+1 202 555 0110"
  }
}
```

Nonempty `RESUME_EMAIL` and `RESUME_PHONE` values override their respective
file fields. Use printable ASCII for the bundled PDF contact font. When `CI` is
set to a nonempty value, the build ignores the file and disables private output.

- `mise run site:build` rebuilds `dist/` with whichever contact fields are
  available. Without either field, the site and PDF still work.
- `mise run resume:pdf` rebuilds the site and writes
  `private/Robert-DeRose-Resume.pdf`. It requires both fields. A failed build
  can leave an earlier private PDF in place. Check the command's exit status.

**Published HTML includes the contact values in reversible form.** Anyone with
the page can read them. Only provide details intended for visitors.

Chrome prints `dist/resume.html` on Letter paper using bundled fonts. The build
rejects more than two pages. Profile URLs can wrap, but email and phone each
need a single line for stamping. If any contact falls outside the first page's
margins, the build stops before writing the PDFs. The public `dist/resume.pdf`
leaves contact text blank. `dist/resume-pdf.json` records its first-page
positions and font. Both the Download PDF button and the local private build
use `site/js/stamp-contact.mjs` to add text and links. A failed browser download
opens the print dialog with the print stylesheet.

## Edit content and layout

- Edit job bullets once in `resume.json` under `work[].highlights`. Optional
  `highlightGroups` add headings. Each `start` is the zero-based index of the
  first bullet in that group. Start at zero and increase strictly. Adjust the
  boundaries when moving bullets between groups.
- The local [JSON Resume](https://jsonresume.org/) theme in `resume-theme/`
  renders the same job wording on screen and paper. Dates show the year or month
  and year. Projects appear in both formats by default. Set `webOnly` on a
  project to omit it from print and PDF, or `printOnly` to omit it from the
  web résumé. The `openSource` footer appears only on screen.
- `projects.json` sets the landing page order, images, descriptions, tags and
  animation directions. Each `project` matches a résumé project name. The
  build takes the shared URL and three- or six-digit hex color from
  `resume.json`. Set `title` for a shorter landing page name. Project names,
  groups, descriptions and tags display as plain text. Project tiles alternate
  between rows of two and three. On load, the tiles fly into place around
  the stationary portrait. Pressing a moving tile holds it in place until
  release or drag-out. Keyboard focus finishes the entrance immediately.
  Reduced motion skips the entrance. An empty list leaves just the introduction.
- `site/index.html` holds the introduction. `site/css/` holds the stylesheets
  and `site/js/` holds browser behavior. On desktop, each vertical wheel or
  trackpad gesture advances one project. Steady or fading input stays on that
  project. After it settles, pause briefly between gestures or swipe again with
  more force to advance. You can reverse direction or select a project
  mid-transition. Short or narrow screens and reduced motion use a vertical
  list. Turning on reduced motion closes the game, restores the name, shows the finished
  portrait and stops both background animations. The portrait stays still if
  motion is enabled again. The résumé stacks its main sections in print, with
  two project columns and three skill columns.
- Hover over the homepage name or hold a finger on it for three seconds to
  play Asteroids. Moving away early cancels the countdown. Tab to the name
  and it immediately starts typing `SHALL WE PLAY A GAME? [Y/N]`, a nod to
  *WarGames* (1983). Press Y or Enter at any time, even while it types.
  The terminal replies `LOVE TO. HOW ABOUT ASTEROIDS?` during the three-second
  countdown. Press N or Escape to dismiss the invitation or cancel the countdown.
  Tabbing away also cancels a keyboard start. The game opens once the countdown
  ends and loading finishes. The portrait is the ship and fires
  laser pulses from its eye. The letters are the first wave. In the second they
  line up and dive at the ship while the project tiles fly in. The boss is the
  Monolith, a black slab with HAL's eye at the top. Breaking half of its modules
  exposes the eye, while bugs walk out of its backdoor and the arena has a
  kernel panic. WASD or the arrow keys move the ship, the mouse aims it, and a
  click or Space shoots. When the mouse has rested for three seconds, or without
  one, the ship aims at the nearest enemy. On a touchscreen a drag moves it and
  it also shoots by itself. Press ↑ ↑ ↓ ↓ ← → ← → B A during the first two waves
  to skip to the boss with three extra lives. Every wave releases project titles
  as power-ups. Set `powerup` in `projects.json` to `life`, `stasis` (slow
  time), `overclock` (double damage), `multi` (triple laser) or `shield`.
  Projects without one get them in this order, by their place in the list.
  Without any projects there are no power-ups and no second wave. Sound starts
  with the first click or key, since browsers block it before that, and M mutes
  it. Esc or the Exit button returns to the page. Reduced motion leaves the name
  still and out of the tab order, and the name settles if the browser cannot run
  WebGL or the game takes more than 15 seconds to start.
- `site/js/asteroids.mjs` runs the game over the page.
  `site/js/asteroids-rules.mjs` holds the waves and each step,
  `site/js/asteroids-ship.mjs` the ship, `site/js/asteroids-boss.mjs` the
  Monolith, and `site/js/asteroids-world.mjs` the state that they share. None of
  the four touches the page, so `test/asteroids.test.mjs` plays the game in
  Node. `site/js/asteroids-controls.mjs` reads the keys and pointer, and
  `site/js/asteroids-hud.mjs` shows the score, messages and result.
  `site/js/asteroids-scene.mjs` draws the state with three.js, using the models
  in `site/js/asteroids-meshes.mjs`. `site/js/asteroids-floor.mjs` moves and
  lights the floor's tiles on the graphics card, and
  `site/js/asteroids-picture.mjs` adds the glow and the screen tearing.
  `site/js/asteroids-sound.mjs` synthesizes the effects and music. The only
  recording is `site/audio/game-over.mp3`, a two-second clip from the film
  Aliens (1986). The browser downloads it when the sound starts, and the Game
  over card credits it if it played. The build takes the letters from the
  heading in `site/index.html`, extracts their outlines from the Anton font and
  bundles everything but the projects into `dist/js/asteroids.mjs`. The browser
  downloads that only while the name is shaking. Slow devices drop to a lower
  resolution, then lose the glow.
- `resume-theme/print.js` defines paper geometry and scaling.
  `scripts/resume-pdf.mjs` uses the same geometry for contact placement. Keep
  the stamping font paired with the printed contact font when changing typography.

## Test and deploy

Run `mise run test` to validate the résumé schema and run the Node and Chrome
tests. The Site tests workflow runs the same command on pull requests. It uses
read-only repository access and synthetic contacts. The tests build temporary
copies, leaving local contact files and existing output directories untouched.

Pushing to `main` or manually running the Pages workflow runs the tests, builds
with the optional `RESUME_EMAIL` and `RESUME_PHONE` GitHub Actions secrets and
publishes only `dist/` to GitHub Pages.
