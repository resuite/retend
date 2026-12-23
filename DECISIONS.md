# Decisions

Choices made while fixing bugs, and why. Each entry says what was picked,
what was not, and which commit carries it. Mechanical fixes (a value that
was simply wrong) are not listed; their commit messages and tests describe
them.

## Ground rules for fixes

- No new public API or options without asking first.
- A change in behaviour is called out, never slipped in with a fix.
- One commit per fix, each with a test named for the behaviour, which fails
  on the old code.
- Internal bookkeeping stays private (module-level `WeakMap`s, `#private`
  fields) rather than new fields on exported classes.

## Router

### When navigations overlap, the newest one wins

Every navigation takes a number when it starts. After each step that waits
(matching, middlewares, lazy components) it checks whether a newer one has
started, and if so stops before changing the route, history or URL.

- Not chosen: ignoring new navigations while one is running (what `Link`
  used to do), or queueing them. Both make the app ignore the user's latest
  click.
- Not chosen: `Cell.task`. It aborts a signal but does not stop the old
  run, so the same checks would still be needed; it would also make
  `navigate()` resolve early when superseded and never reject. If
  middlewares ever need a cancel signal, an `AbortController` per
  navigation is the way to add it.
- `isNavigating` counts navigations that have started and not finished, so
  it stays true until every one has settled.
- Commits: `9972adca` (ROUTER-03), `e6f875ab` (Link no longer ignores
  clicks while navigating).

### The browser's URL is the truth for `sync()`

`sync()` is a navigation like any other and takes over from one still in
progress. A sync to the page the router is already on cancels a navigation
in flight, because the browser says that is where the user is.

- After `router.back()` (or a stack-mode cut), the browser goes back a moment
  later and reports it with a `popstate`. `attachRouter` knows it asked for
  that move, so it does not sync to it, and holds history changes made in the
  meantime until it lands. A navigation started in that gap is kept.
- A request for the page the newest navigation is already loading waits for
  it instead of starting over. `DOMContentLoaded` and `load` both sync, and
  a double click on a link no longer loads twice. The exception is while that
  navigation's middlewares run: one of them may be asking, and would wait for
  itself, so the request starts over.
- Commit: `ee0da538` (ROUTER-05).

### How a sync is recorded in the router's history

A sync to the page just before the current one is treated as the browser
going back: the current page is removed. Any other URL is a new page.

- Limit: the router only sees the URL, not which button was pressed.
  Jumping back several pages at once (the long-press menu) is recorded as
  a new page in the default mode. Stack mode cuts back to it correctly.
- Not done: storing a position in each browser history entry, which would
  make every case exact. A bigger change, left for later.
- Commit: `54477dc4` (ROUTER-04).

### A redirect keeps the original navigation's push or replace

A pushed navigation that redirects pushes, so the page the user came from
stays in history and the redirecting URL never appears. A replace that
redirects replaces. A sync that redirects replaces, because the browser
already shows the redirecting URL.

- Commits: `404c2d44` (ROUTER-02), `54477dc4`.

### Redirects are counted across a whole navigation

Route redirects and middleware redirects share one count per navigation,
and both stop at `maxRedirects`. The count belongs to the navigation, and a
redirect passes it on to the one it starts, so overlapping navigations do not
affect each other's. A middleware redirect to the same path, however it is
written (`/about.html`), is ignored before the limit is checked.

- Commits: `e340ee69` (ROUTER-06), `47894687` (ROUTER-16).

### Building URLs from patterns and redirect targets

- When a redirect target has its own query, its parameters replace
  requested ones of the same name; the rest of the requested query is kept.
- The target's hash wins when it has one; otherwise the requested hash is
  kept.
- A `*` in a redirect target takes the requested segment at the same
  position. Targets whose prefix has a different number of segments
  (`/old/*` to `/archive/2024/*`) would pick the wrong segment. Not handled;
  believed rare.
- Commit: `e635cba9` (ROUTER-07).

### Non-ASCII paths

Static route segments also match the decoded requested segment, so
`/café` and `/caf%C3%A9` both reach a route written as `/café`.
Parameter values stay percent-encoded, as before, so apps receive the same
values they always did.

Full paths (`fullPath`, the router's history, what middlewares and events
get) are always in the form the browser reports: percent-encoded, so
`/café` is `/caf%C3%A9`. The router compares them with the browser's URL, and
two spellings of one page would count as two pages. `path` keeps the route's
own spelling.

- Commit: `24afadf0` (ROUTER-12).

### Outlet redraws when its level's path or component changes

The Outlet watches `{ path, component }`. `@adbl/cells` compares plain
objects by contents before notifying, so moving between child pages of one
layout keeps that layout mounted, while switching to a sibling layout on
the same path swaps it.

- Commit: `be5801b1` (ROUTER-08).

### What `Link` handles and what it leaves to the browser

- The caller's `onClick` runs first. If it calls `preventDefault()`, the
  link does not navigate.
- Left to the browser: Cmd/Ctrl, Shift and Alt clicks, any button but the
  main one, a `target` other than `_self`, a `download` attribute, and a
  link to a fragment of the current page.
- Relative hrefs (`api`, `?tab=2`, `#part`) are resolved against the
  current page, the way the browser resolves the anchor.
- `active` compares whole path segments: `/docs` is active on `/docs` and
  `/docs/api`, not on `/docs-old`. `/` is active only on `/`.
- A link that names a query or hash (`/docs?tab=1`) is active only on that
  page, while the page has the parameters and hash the link names. Other
  parameters of the page do not matter.
- Commit: `e6f875ab` (ROUTER-14).

### View transitions

A navigation that starts while a transition's update runs (a redirect)
runs inside that transition instead of starting another, which would skip
the first. With no document (GPUI, the server), navigations run without a
transition. A failed update fails `navigate()` with its own error.

- Commit: `53027cfe` (ROUTER-17).

### Metadata is resolved once per navigation

Each matched route's metadata, and its component's, is resolved once and
reused when metadata is collected again after lazy components load. The map
is rebuilt in route order each time, so nested routes still win over their
parents.

- Commit: `4bb561dc` (ROUTER-20).

### Known behaviour left as it was

- `replace()` in stack mode swaps the current page without looking further
  down the stack, so the same page can appear twice.

## Control flow

### Reactive `Switch` cases take no arguments

A case of a reactive `Switch` used to receive the value, while a static one
did not. Neither does now, as the types always said: the case already knows
its value. The default case and the cases of `Switch.OnProperty` still
receive it. An untyped case that read the argument has to use the cell.

- Commit: `5554c4fe`.

### Promises in cells

Wherever a cell's promise is rendered (text, `If`, `Switch`, `For`,
attributes, classes, styles, raw HTML, `FluidList`), one that settles after a
newer value is dropped. They share one helper, `latestOnly`, exported from
`retend` for the other Retend packages.

### Hot updates link scopes by export name first

A scope that a hot-updated module exports is a new version of the one it
replaces, and the nearest provider of either supplies the value. A scope found
again only by where it was defined may instead come from code that creates
scopes dynamically, and nothing tells the two apart. Its links are followed
only when a consumer would otherwise find no provider.

## Web renderer

### `<ShadowRoot>` works anywhere among an element's children

A `<ShadowRoot>` can sit directly in an element, in a fragment, inside `If`,
`Switch`, `For` or `Await`, or be what a component returns. Its content
renders into the shadow root of the nearest element around it, and is removed
when the branch holding it goes away.

- The browser never removes a shadow root, so after the branch goes away the
  element keeps an empty one, and its regular children stay hidden while it
  does. Documented in the Shadow Root guide.
- Several `<ShadowRoot>`s in one element share its shadow root, their content
  in the order the components appear, including after `For` reorders them.
- How it works: the `<ShadowRoot>` leaves a `<!--retend:shadow-root-->`
  comment where it was placed, and its content sits between
  `<!--retend:shadow-start-->` and `<!--retend:shadow-end-->` in the shadow
  root. Server output now has these comments for every shadow root; the
  serialization tests were updated to match.
- Not chosen: making a `ShadowRoot` inside `If` an error and asking for the
  `If` inside the `ShadowRoot` instead. That would have been an unwritten
  constraint.
- Follow-on: components that render a `ShadowRoot` now hot-reload in place
  like any other; before, hot reload refused to update them. Two HMR tests
  were changed to expect the update.
- `appendShadowRoot` was removed from `retend-web/dom-ops`; it was plumbing
  between Retend packages, replaced by the marker mechanism.

### Hot-reload boundaries are skipped while hydrating (WEB-01)

Components hydrated from server HTML are rendered without a hot-reload
boundary, because the server does not render one. Retend's own setup never
hydrates in development (`vite dev` renders pages in the browser), so this
only affects custom setups that hydrate development builds; there, components
on the first page need a reload to show edits.

- Not chosen: having the server render boundary markers in development.
- No automated test: the development flag is fixed in each module when it is
  built, and the test environment cannot switch it on.

### camelCase HTML props map to their real attribute names (WEB-05)

Props typed in camel case whose HTML attribute is the same word in lower case
(`readOnly`, `colSpan`, `rowSpan`, `srcSet`, `crossOrigin`, `noValidate`,
`encType`, and the rest listed in `utils.js`) are written as that lowercase
attribute. Other camelCase props are still hyphenated, as SVG needs
(`strokeWidth` is `stroke-width`).

- Not chosen: changing the JSX types to lowercase names, a public API change.

### `value` and `checked` set what the field shows (WEB-06)

When a reactive `value` or `checked` changes, the element's property is set,
so the field shows it even after the user has typed or clicked. What the user
types stays until the value changes again. The attribute is still written,
for server output. `<textarea value>` works the same way. A `<select>` whose
options do not have the value yet takes it once one does; after that, what the
user picks stays when the options change. Only fields work this way: on
`<progress>`, `<li>`, checkboxes and buttons, `value` is just the attribute.

- Not chosen: fully controlled fields that put back the bound value on every
  keystroke.

### `value` on `<select>` and `<textarea>` in the JSX types

The JSX types now accept `value` on `<select>` and `<textarea>`, which the
renderer already supported (see WEB-06). Asked for after the FluidList
playground had to mark the chosen `<option>` with `selected` instead.
`<textarea>` had the same gap and was fixed with it.

### Build plugin details

- The Vite plugin leaves `?raw`, `?url`, `?inline` and `?worker` imports of
  component files alone; any other query no longer hides a component module.
- The Rspack plugin imports `node:url` with a type-check exception, because
  `retend-web` has no Node.js types and the plugin only runs in Node.
- `retend-web` now runs its plugin tests with `node --test`.

## Server rendering and static build

### A path that matches no route fails the build (SERVER-04)

When a page in `pages` matches no route, the build stops with an error that
names the path and gives the router's reason. Before, the empty page was
written as `index.html`.

- Not chosen: skipping the path with a warning. The build would succeed
  with a page missing.
- Commit: `b32399cc`.

### Attribute names follow the browser's rule (SERVER-03)

The virtual DOM's `setAttribute` throws an `InvalidCharacterError` for an
empty name or one with whitespace, NULL, `/`, `=` or `>`, the same rule the
browser applies. Names such as `xlink:href` and `data-*` still work.

- Not chosen: escaping or dropping bad names quietly while rendering. The
  same code would then throw in the browser and pass on the server.
- Commit: `dc81976e`.

### Script and style text is escaped, not refused (SERVER-02)

`</script` and `</style` inside `<script>` and `<style>` text are written as
`<\/script` and `<\/style`. JavaScript, JSON and CSS read these the same
way, so the content keeps working. A `<script` tag in the text is written as
`\u003Cscript`: after a `<!--` it would keep the real end tag from closing the
element.

- Commit: `d15f699f`.

### No comments inside text-only elements (SERVER-05)

Server HTML leaves comments out of `<title>`, `<textarea>`, `<script>` and
`<style>`, because the browser reads them as text there.

- Known limitation, not new: hydrating control flow (`If`, `For`, ...)
  placed directly inside `<title>` or `<textarea>` still throws, since the
  range markers it looks for cannot be sent there. Plain text and cells
  work.
- Commit: `a6787064`.

### How built pages are named (SERVER-06)

A page's file is named from its pathname only: `/` and `/docs/` become an
`index.html`, `/about?tab=1` becomes `about.html`. Links in redirect pages
put `.html` before the query (`/about.html?tab=1`) and leave `/` as it is.

- Commit: `592cf785`.

### One file per page; a rendered page beats a redirect page (SERVER-09)

When two paths produce a file of the same name, it is emitted once. If one
of them is a real page and the other only redirects, the real page is kept.
Redirect pages are a subclass of `HtmlOutputArtifact`, `RedirectPageArtifact`,
marked internal.

- Global context and the build environment are restored and closed whether
  the build succeeds or fails (SERVER-08).
- Commit: `ed7da5e0`.

### Virtual elements have `style` (SERVER-12)

Virtual elements now have a `style` object with `getPropertyValue`,
`setProperty` and `removeProperty`, backed by the `style` attribute, so
style values from cells (including async ones) reach the server HTML.

- Public API addition: `element.style` on virtual elements, and the
  `VStyleDeclaration` class exported from `retend-server/v-dom`. It mirrors
  the browser's API rather than adding a new one.
- Commit: `ad73493c` (with SERVER-11, 13, 14 and 15).

### Tests

`retend-server` now runs its build tests with `node --test`. Two of them run
a small Vite build with the plugin, which takes a few hundred milliseconds.

## Utils

### A key removed in another tab goes back to its starting value (UTILS-02)

When another tab removes a key that `useLocalStorage` or `useSessionStorage`
holds, or clears the storage, the cell goes back to the starting value it was
created with. Nothing is written back, so storage stays empty until this tab
sets the value again.

- Not chosen: setting the cell to `null`. A cell declared as
  `useLocalStorage('theme', 'light')` would hold a value its type does not
  allow.
- Stored JSON that cannot be read also gives the starting value, and the
  unreadable entry is replaced with it.
- When storage is blocked or full, the cell keeps working in memory and one
  warning is logged, as it already behaved during server rendering.
- UTILS-01, 02 and 03 share one commit: they are one rewrite of the same
  function. Commit: `c3efe254`.

### Empty number and date fields in `Input` (UTILS-09)

An empty number field gives the model `NaN`, and an empty date field an
invalid `Date`. Writing either back clears the field. The model's types stay
`number` and `Date`.

- Not chosen: `null`, which would change the public types.
- The model's starting value wins over the field's own `value`, unless it is
  `null` or `undefined`; then the model takes the field's value. Before, any
  falsy model value (`''`, `0`, `false`) gave way.
- Dates are written as `YYYY-MM-DD` in UTC, matching how `new Date()` reads a
  date field; date-times are written in local time, matching how it reads
  those.
- Commit: `9d1c04b0`.

### `FluidList` continues interrupted moves (UTILS-10)

The code that carries a moved item on from where it was, when the list
changes again mid-move, now runs; before, a flag kept it off, and interrupted
items jumped. A moved item is also held where it was until its new animation
starts.

- Not chosen: deleting the code and keeping the jump.
- Checked by hand in the playground: with a 2-second move interrupted
  halfway, no item jumps. Under very fast repeated changes (the playground's
  Rapid fire), a few items still jump a short way at each change; before,
  every item did.
- Holding a moved item first left it stuck out of place under fast repeated
  changes: a finishing older move cleared the place it was saved at, so its
  hold was never let go. Each saved place is now used once and the hold is
  always let go. Its test runs three rounds of quick changes, since whether
  an item is left behind depends on how the changes overlap; on the old code
  it failed in three runs out of four.
- Commits: `ccc842db`, `17ee2553`.

### `FluidList` accepts async lists

`items` can be an async cell (`Cell.derivedAsync`) as well as a plain one.
Agreed as a feature after UTILS-10; it widens the public type of `items`.

- The list is empty until the first list loads. While a new list loads, the
  current items stay on screen, and they move to their new places once it
  arrives. A list that loads after a newer one was asked for is dropped.
- An enclosing `Await` waits for the first list, so fallbacks and server
  rendering show the loaded items, as they do for `For`.
- How: `FluidList` follows the async cell with a plain cell of its own and
  does its layout and animation from that. Before, it read `.length` of the
  cell's promise, so every row and column count was `NaN`.
- The playground has a "Load the list asynchronously" option with a delay.

### Setup-based hooks and server rendering

- `useLiveDate` starts its timer when the first component using it is set up
  and stops it when the last one goes away (UTILS-06, `95f15fe0`). Called
  outside a component, the date ticks only after setup effects have run.
  During server rendering it does not tick; before, it started a timer there
  that never stopped.
- `useWindowEventListener` adds its listener at setup rather than during
  render (UTILS-07, `6ee65b41`).
- `useDocumentVisibility` gives `'visible'` during server rendering
  (UTILS-05, `c676d0d3`).

### Not reproduced

UTILS-13 also said the transition could pick another animation of the
element as its own. A test could not make that happen, since the
transition's own rule replaces the element's CSS animations and restored
transitions are added after it. The transition now finds its animation by
name anyway; the commit's test covers the case that did fail, a duration of
0 (`6c4e3f8a`).

### Playground

`experiments/fluid-list-playground` is a page for trying `FluidList` by hand:
every option, add, remove and reorder, an interrupted move and rapid changes.
Run it with `pnpm --filter fluid-list-playground dev`.

## Oxlint plugin

### `no-derived-in-jsx` checks returns only in components (OXLINT-01)

What a component returns is rendered, so a `Cell.derived()` made there is
reported like one in JSX. A component here is a top-level function with a
capitalised name. Hooks and helpers returning a derived cell are not
reported.

- Not chosen: dropping the return check. A component returning
  `For(items, (item) => { const x = Cell.derived(...); ... })` would no
  longer be checked.
- Commit: `60316439`.

### Kept as they are

- `prefer-onconnected-for-ref-dom-use` (OXLINT-07): every `Cell.source(null)`
  in a component is still treated as a DOM ref. State that starts as `null`
  and is read in `onSetup` is better modelled another way, so the report
  stands.
- `no-templated-class` (OXLINT-08): any `+` in a `class` value is still
  reported, including in conditions such as `index + 1 === total`. Work that
  out in the component, outside the JSX, and pass the result.

### Other changes in reports

- A two-argument `.set()` and a `.get()` with an argument are no longer
  taken for cell calls (OXLINT-02, `652b53a2`).
- `no-inline-object-type` now also reports inline object types in function
  type parameters, such as `(props: { id: string }) => ...`, which the same
  skip had hidden (OXLINT-06, `4b440d6c`).
- Over docs, devtools, experiments, tests and retend-utils, the recommended
  rules reported 508 problems before these fixes and 509 after: two
  `no-derived-in-jsx` reports on hooks are gone, and three
  `no-inline-object-type` reports are new.

### Tests

The plugin's new tests (`tests/oxlint.test.mjs`) run oxlint itself with
one rule on a short piece of code, through `tests/lint.mjs`. The older tests
build syntax trees by hand, which can differ from what oxlint gives the rules.

## Scaffolding CLI

### The CLI never deletes what it did not create (START-04)

If a folder that is not empty, or a file, already has the project's name,
the CLI stops with an error before writing anything. An empty folder can be
used; if the run then fails, only what it put in the folder is removed, and
the folder stays. A folder the run created is removed on failure. Failures
and cancelling exit with code 1.

- Not chosen: asking whether to overwrite, like `create-vite`. It would add a
  prompt and an `--overwrite` flag for `--default` runs.
- Commit: `dbac8b95`.

### `--name` wins over a bare name (START-05)

When both are given, `--name=foo` is used. The word after `--commit` is that
option's value, never the project name.

- Commit: `02e2dff7`.

### GPUI identifiers for names starting with a digit (START-06)

A project name that does not start with a letter gets an `app-` prefix in
the app identifier only: `2048` becomes `dev.retend.app-2048`. Its folder and
package name stay `2048`.

- Not chosen: refusing such names for GPUI projects.
- Commit: `4b9dec07`.

## DevTools

### Screenshots are cropped, not wrapped (DEVTOOLS-01)

A component whose output is several nodes, or a range such as an `If`'s, is
captured by drawing its parent and cropping to the area from its first node
to its last. Nothing on the page moves. Anything the parent draws behind the
component shows in the picture.

- Not chosen: moving the whole range into a wrapper and back, which still
  moves live content while the picture is taken.
- Commit: `4a4fc668`.

### Picking takes the nearest component, wherever its box is (DEVTOOLS-04)

Picking used to stop at the first ancestor whose box did not contain the
cursor. It now takes the nearest ancestor a component rendered, so
`display: contents` containers and overlays outside their parent's box
work.

- Commit: `bf73acff`.

### Tests

DevTools had no tests. Its tests live in `tests/devtools/` in the browser
suite, which now resolves DevTools' `@/` imports. The hot-update test
simulates development mode by giving every component a hot-reload boundary,
since the test build cannot switch the development flag on.

## GPUI

### Disabled buttons swallow presses, as browsers do (GPUI-RUST-01)

A press on a disabled `<button>` or anything inside it fires no `mousedown`,
`mouseup`, `click` or `dblclick` on the button, its children or its
ancestors. It does not count as a mouse down outside anything, and the
button does not enter `:active`. `contextmenu` is not a press and still
fires.

- Not chosen: stopping only the button's own handlers, which would still let
  a parent's `onClick` fire.
- Commit: `d4e4aae9`.

### `showMenu` opens at its position, unless that is the click (GPUI-RUST-04)

On macOS, a menu requested during a right-click opens from the click's event
only when its position is within 4 points of the click; that keeps the items
AppKit adds there, such as Writing Tools and Services. Anywhere else it opens
at the position given.

- Not chosen: always opening at the position, which would lose those items in
  the text menu.
- Only the decision is unit-tested; the AppKit menu loop cannot run in a test.
- Commit: `2ec09c6c`.

### Other behaviour

- A node given twice to `writeRange` or `appendNodes` goes in once, at its
  last place, as in the DOM (GPUI-02, `897a9afd`).
- In development, windows unmount before the application's `cleanup()` runs
  and its context is cleared, at shutdown and on a full reload (GPUI-05,
  `a36cfa83`). Production closes its last window before cleaning up already.
- If the first window of a production app fails to render, the app shuts
  down with exit code 1 after running its cleanup (GPUI-04, `5e1c9824`).
