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

- Trade-off: after `router.back()` (or a stack-mode cut), the browser's own
  `popstate` echo arrives as a sync to the current page. A navigation that
  starts in that short gap is dropped.
- A request for the page the newest navigation is already loading waits for
  it instead of starting over. `DOMContentLoaded` and `load` both sync, and
  a double click on a link no longer loads twice.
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
and both stop at `maxRedirects`. The count starts over only for a
navigation that is not itself a redirect. A redirect tells the navigation
it starts to keep counting through a private flag, so `navigate()`'s public
options are unchanged. A middleware redirect to the same path is ignored
before the limit is checked.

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
for server output. A `<select>` applies its value again once its options are
added; `<textarea value>` works the same way.

- Not chosen: fully controlled fields that put back the bound value on every
  keystroke.

### Build plugin details

- The Vite plugin leaves `?raw`, `?url`, `?inline` and `?worker` imports of
  component files alone; any other query no longer hides a component module.
- The Rspack plugin imports `node:url` with a type-check exception, because
  `retend-web` has no Node.js types and the plugin only runs in Node.
- `retend-web` now runs its plugin tests with `node --test`.
