# benable-app-prototype

A local, iteratable copy of the live Benable mobile app prototype at
[amine-benable-app-prototype.benny.benable.com](https://amine-benable-app-prototype.benny.benable.com).

The source for this copy was scraped from the live deployed Next.js prototype
(rendered DOM + public assets), then ported into the in-house Vite + React 19
+ Tailwind v4 + shadcn/Radix conventions used by the rest of the prototypes
in this directory.

## Run it

```bash
npm install        # one-time
npm run dev        # http://localhost:5192/benable-app-prototype/
```

Or via the Claude Code preview tools:

```text
preview_start name=benable-app-prototype
```

## What's in here

```
public/images/          # 109 static assets mirrored from the live server
                        # (avatars, list covers, social icons, 11 brand SVGs,
                        # iphone-frame.png, etc.)
src/
  app/globals.css       # Tailwind v4 + Benable design tokens (#7A5CFA purple,
                        # Inter font, full color/radius/shadow system).
                        # @source points at captured/*.html so Tailwind picks
                        # up the utility classes used in the raw HTML inject.
  captured/home.html    # Cleaned rendered DOM from the live prototype
                        # (177KB → 141KB after stripping Next.js dev-mode
                        # scripts, RSC comments, devtools chrome, and after
                        # rewriting /_next/image?url=… URLs to /images/…).
  pages/MobilePreviewPage.tsx
                        # Imperatively injects captured/home.html on mount
                        # (innerHTML directly, NOT dangerouslySetInnerHTML —
                        # React's reconciler kept replacing the DOM on every
                        # state change, wiping mutations). Runs a stack-based
                        # nav state machine: discovers each screen's slide-in
                        # panel by anchor heading, toggles data-benable-active
                        # so a CSS !important rule overrides the inline
                        # `translateX(100%)` and slides it in. Event delegation
                        # on the root catches Back/Dismiss/Close, hamburger,
                        # drawer items, and modal triggers.
.recon/                 # Recon artifacts: full DOM capture JSON, prototype CSS,
                        # screenshots, mirror logs. Gitignored — kept for
                        # reference when porting sections to components.
```

## Status (May 2026)

**Visual:** 1:1 with the live prototype's home state. The Kenzie Foster
creator-profile screen renders pixel-faithful — iPhone frame, gradient header,
avatar/verified badge/socials, bio, category chips, list-cover images, bottom
tab bar. Verified by side-by-side screenshots.

**Navigation works.** Same iOS slide-in pattern the live app uses (the inline
`transform: translateX(100%)` on each panel is overridden by our CSS rule to
`translateX(0)` when the panel is in the active nav stack). All these screens
are reachable both from the in-prototype triggers and the floating dev
navigator (top-left of the page):

- Profile (Kenzie Foster) — home / always-visible base
- Menu drawer — hamburger button on profile opens it. Drawer items
  (`Dashboard / Brand Collabs / Bookmarks / Settings / Contact us / Sign out /
  Insights / Tune-up / Cashback / Brand partners`) route to their screens
  (only Brand Collabs & Brand partners have captured screens; the rest just
  close the drawer)
- Brand Collabs form (Personal details, Phone input) — from drawer
- Established Brands sub-sheet (Nike/Adidas/Gucci/LV/Prada/Burberry/etc.) —
  inside Brand Collabs
- Emerging Brands sub-sheet (Rare Beauty/ILIA/Merit/Westman Atelier/etc.) —
  inside Brand Collabs
- Campaigns (New/Active/Finished tabs + empty state)
- Brands directory + Suggest-a-Brand bottom-sheet modal
- Pikora campaign flow (product selection, shipping, Coming Up Next, Place
  Order) + Edit-shipping bottom sheet + Campaign Details modal

**Stack semantics.** Sub-sheets and modals keep their parent screen visible
underneath them (e.g., `[brands, suggest-brand]` = Brands directory with the
Suggest modal stacked on top). `Back` / `Dismiss sheet` / `Close` buttons all
pop one entry off the stack.

**Floating dev navigator.** Top-left of the page, outside the iPhone. Jumps
to any screen at any depth — sub-sheet entries auto-push their parent so the
context renders correctly. Useful while we still need to wire some triggers
(e.g., the in-prototype "Next" button on Brand Collabs that should open the
Established Brands sheet).

## Known faithful-to-source quirks

- **65 brand PNGs render as broken images.** Files like `/images/brands/gucci.png`,
  `/images/brands/louisvuitton.png`, etc. return 404 on the live server too —
  we verified this with curl. The live prototype has the same broken images;
  it visually falls back to a letter avatar (e.g. "O" for Olay) for some
  brands via what's presumably an `onError` handler in the original component.
  When we componentize, we can replicate that fallback.

## Iteration roadmap

1. **Componentize home state.** Extract the visible profile screen into
   `src/components/profile/*` with typed props for avatar, follower counts,
   social links, bio, lists, list cards. Pull mock data into
   `src/data/profile.ts`.
2. **Wire the dev panel.** Implement the `Brand collab flow` toggle (and
   any other feature flags) via React context.
3. **Componentize each hidden flow** one at a time: drawer menu → Brand Collabs
   form → Brands sheet → Campaigns → Pikora campaign flow.
4. **Replace broken brand PNGs with letter-fallback component** matching the
   live prototype's behavior.
5. **Pull missing iOS-only states** that may not be in the captured DOM by
   re-navigating the live prototype, clicking each flow, and re-capturing.

## How this was built

See `.recon/` for full recon artifacts. The scrape workflow:

1. Mirrored 109 public assets with curl into `public/images/`
2. Used Playwright to render the live prototype at iPhone viewport (393×852),
   captured `document.body.outerHTML` + image inventory + button/heading lists
3. Preprocessed body HTML: stripped `<script>` and Next.js render-boundary
   comments, rewrote all `/_next/image?url=%2F…` URLs to direct `/images/…`
   paths, dropped the outer `<body>` wrapper
4. Injected the cleaned HTML via `dangerouslySetInnerHTML` with a base-URL
   rewrite for `/images/` so assets resolve correctly across dev and gh-pages
5. Pointed Tailwind v4's `@source` at `captured/*.html` so utility classes
   used in the raw HTML are emitted by the build
