import { useCallback, useEffect, useRef, useState } from "react";
import capturedHome from "@/captured/home.html?raw";

/**
 * MobilePreviewPage — renders the captured rendered DOM from the live prototype
 * at https://amine-benable-app-prototype.benny.benable.com.
 *
 * Navigation model
 * ----------------
 * The live prototype renders every screen into the DOM at once and hides
 * inactive ones with an inline `transform: translateX(±100%)` (slide-in panels
 * and the left-side drawer) or `translateY(100%)` (bottom sheets). When the
 * user taps a nav target, React animates the transform back to `0`.
 *
 * Our captured HTML preserves every screen but, because we stripped the JS,
 * the React state machine that drives the transforms is gone. So:
 *  - We walk the injected DOM and find every "hidden sheet" by its inline
 *    transform.
 *  - A stack-based React state describes which sheets are currently active.
 *    Stack semantics: `[]` = home (profile); `['brand-collabs']` = on Brand
 *    Collabs; `['brands','suggest-brand']` = Brands open with the Suggest
 *    bottom sheet on top; etc.
 *  - On stack change, we set `transform: translate*(0)` on the active sheets
 *    and restore the stored original (off-screen) transform on the rest.
 *  - Event delegation on the root catches clicks on in-prototype triggers
 *    (`aria-label="Back"`, drawer items, hamburger button, etc.) and pushes/
 *    pops the stack.
 *
 * A floating dev navigator in the top-left lets you jump to any screen.
 */

type Screen =
  | "home"
  | "menu"
  | "brand-collabs"
  | "established-brands"
  | "emerging-brands"
  | "campaigns"
  | "brands"
  | "suggest-brand"
  | "pikora"
  | "campaign-details"
  | "edit-shipping";

type Sheet = Exclude<Screen, "home">;
type Stack = Sheet[];

// Anchor: an element whose textContent uniquely identifies the screen so we
// can walk up to its slide-in panel. Must be unique across the entire captured
// DOM — e.g., "Pikora" appears both as a brand-list item inside Brands AND in
// the Pikora campaign screen, so we use "Coming Up Next" (unique to Pikora).
const PANEL_ANCHORS: Record<Sheet, { tag: string; text: string }> = {
  menu: { tag: "p", text: "Menu" },
  "brand-collabs": { tag: "h1", text: "Brand Collabs" },
  "established-brands": { tag: "p", text: "Established Brands" },
  "emerging-brands": { tag: "p", text: "Emerging Brands" },
  campaigns: { tag: "h1", text: "Campaigns" },
  brands: { tag: "h1", text: "Brands" },
  "suggest-brand": { tag: "h2", text: "Suggest a Brand" },
  pikora: { tag: "p", text: "Coming Up Next" },
  "campaign-details": { tag: "p", text: "Campaign Details" },
  "edit-shipping": { tag: "p", text: "Edit shipping address" },
};

const SCREEN_LABELS: Record<Screen, string> = {
  home: "Home (Profile)",
  menu: "Menu (drawer)",
  "brand-collabs": "Brand Collabs",
  "established-brands": "  ↳ Established Brands",
  "emerging-brands": "  ↳ Emerging Brands",
  campaigns: "Campaigns",
  brands: "Brands directory",
  "suggest-brand": "  ↳ Suggest a Brand",
  pikora: "Pikora campaign",
  "campaign-details": "  ↳ Campaign Details",
  "edit-shipping": "  ↳ Edit shipping",
};

// Dev-navigator targets: when the user clicks a screen, push this exact stack
// (so picking a sub-sheet brings its parent along).
const NAV_TARGETS: Record<Screen, Stack> = {
  home: [],
  menu: ["menu"],
  "brand-collabs": ["brand-collabs"],
  "established-brands": ["brand-collabs", "established-brands"],
  "emerging-brands": ["brand-collabs", "emerging-brands"],
  campaigns: ["campaigns"],
  brands: ["brands"],
  "suggest-brand": ["brands", "suggest-brand"],
  pikora: ["pikora"],
  "campaign-details": ["pikora", "campaign-details"],
  "edit-shipping": ["pikora", "edit-shipping"],
};

// Drawer items → destination. Entries without a captured screen just close
// the drawer (return to home) — Dashboard/Settings/Bookmarks etc. aren't in
// the captured DOM yet.
const DRAWER_DEST: Record<string, Screen> = {
  "Brand Collabs": "brand-collabs",
  "Brand partners": "brands",
  Dashboard: "home",
  Bookmarks: "home",
  Settings: "home",
  "Contact us": "home",
  "Sign out": "home",
  Insights: "home",
  "Tune-up": "home",
  Cashback: "home",
};

function isHiddenSheet(el: Element): boolean {
  if (!(el instanceof HTMLElement)) return false;
  const style = el.getAttribute("style") || "";
  return /transform:\s*translate[XY]\(-?100%\)/.test(style);
}

function findPanel(
  root: HTMLElement,
  cfg: { tag: string; text: string },
): HTMLElement | null {
  const anchor = Array.from(root.querySelectorAll(cfg.tag)).find(
    (e) => e.textContent?.trim() === cfg.text,
  );
  if (!anchor) return null;
  let n: HTMLElement | null = anchor as HTMLElement;
  for (let i = 0; i < 14; i++) {
    n = n?.parentElement ?? null;
    if (!n) return null;
    if (isHiddenSheet(n)) return n;
  }
  return null;
}

function setPanelVisible(panel: HTMLElement, visible: boolean, id?: string): void {
  // Toggle a data attribute that CSS rules with !important pick up. We don't
  // mutate panel.style.transform directly because React's reconciler can
  // revert post-render style mutations. The CSS override is resilient.
  panel.dataset.benablePanel = id || "?";
  if (!visible) {
    delete panel.dataset.benableActive;
    return;
  }
  // Detect axis from the original transform so we slide on the same one
  // (keeps the 350ms iOS animation interpolating cleanly).
  const style = panel.getAttribute("style") || "";
  if (/translateY\(/.test(style)) {
    panel.dataset.benableActive = "y";
  } else {
    panel.dataset.benableActive = "x";
  }
}

function stacksEqual(a: Stack, b: Stack): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

export default function MobilePreviewPage() {
  const containerRef = useRef<HTMLDivElement>(null);
  const [stack, setStack] = useState<Stack>([]);
  // Tracks whether the imperative-mount effect has finished. Visibility and
  // click-delegation effects gate on this so they don't fire before the DOM
  // exists.
  const [mounted, setMounted] = useState(false);

  // Set the captured HTML imperatively on mount and never let React touch it
  // again. With dangerouslySetInnerHTML + a state-driven parent, React's
  // reconciler kept replacing the inner DOM on every nav change — wiping our
  // applied transforms and mid-flighting the 350ms slide animation. Doing the
  // innerHTML set ourselves makes the captured DOM stable across re-renders.
  useEffect(() => {
    if (!containerRef.current) return;
    const base = import.meta.env.BASE_URL.replace(/\/$/, "");
    const html = base
      ? capturedHome.replaceAll("/images/", `${base}/images/`)
      : capturedHome;
    containerRef.current.innerHTML = html;
    setMounted(true);
  }, []);

  const top: Screen = stack[stack.length - 1] ?? "home";

  const goTo = useCallback((s: Screen) => setStack(NAV_TARGETS[s]), []);
  const push = useCallback(
    (s: Sheet) =>
      setStack((prev) => (prev.includes(s) ? prev : [...prev, s])),
    [],
  );
  const pop = useCallback(() => setStack((prev) => prev.slice(0, -1)), []);

  // Apply visibility on every stack change. Gated on `mounted` so it runs only
  // after the captured HTML is in the DOM.
  useEffect(() => {
    if (!mounted) return;
    const root = containerRef.current;
    if (!root) return;
    const panels: Partial<Record<Sheet, HTMLElement>> = {};
    for (const [id, cfg] of Object.entries(PANEL_ANCHORS)) {
      const p = findPanel(root, cfg);
      if (p) panels[id as Sheet] = p;
    }
    for (const [id, panel] of Object.entries(panels)) {
      if (!panel) continue;
      setPanelVisible(panel, stack.includes(id as Sheet), id);
    }
  }, [stack, mounted]);

  // Wire in-prototype nav triggers via event delegation. Gated on `mounted`.
  useEffect(() => {
    if (!mounted) return;
    const root = containerRef.current;
    if (!root) return;

    const onClick = (e: MouseEvent) => {
      const btn = (e.target as HTMLElement).closest("button");
      if (!btn || btn.closest(".fixed.left-4")) return; // ignore dev nav

      const label = btn.getAttribute("aria-label") || "";
      const text = btn.textContent?.trim() || "";

      // 1. Back / Dismiss / Close → pop the stack
      if (label === "Back" || label === "Dismiss sheet" || label === "Close") {
        pop();
        e.stopPropagation();
        e.preventDefault();
        return;
      }

      // 2. Drawer items → navigate
      if (top === "menu" && text in DRAWER_DEST) {
        goTo(DRAWER_DEST[text]);
        return;
      }

      // 3. "Suggest a Brand" inside Brands → push the bottom-sheet modal
      if (text === "Suggest a Brand" && top === "brands") {
        push("suggest-brand");
        return;
      }

      // 4. Address row inside Pikora → push the Edit-shipping bottom sheet
      if (top === "pikora" && /Mason street/i.test(text)) {
        push("edit-shipping");
        return;
      }

      // 5. Bottom-tab "Profile" anywhere → back to home
      if (text === "Profile" && stack.length > 0) {
        setStack([]);
        return;
      }

      // 6. Hamburger menu on profile (the second unlabeled button in the
      //    profile screen header area — first is search).
      const onHome = !btn.closest('[style*="translateX("]') &&
                     !btn.closest('[style*="translateY("]');
      if (!label && !text && onHome) {
        const allEmpty = Array.from(root.querySelectorAll("button")).filter(
          (b) =>
            !b.textContent?.trim() &&
            !b.getAttribute("aria-label") &&
            !b.closest(".fixed.left-4") &&
            !b.closest('[style*="translateX("]') &&
            !b.closest('[style*="translateY("]'),
        );
        const idx = allEmpty.indexOf(btn);
        if (idx === 1) push("menu");
      }
    };

    root.addEventListener("click", onClick);
    return () => root.removeEventListener("click", onClick);
  }, [stack, top, push, pop, goTo, mounted]);

  return (
    <div className="relative">
      <div ref={containerRef} className="min-h-screen w-full" />

      {/* Floating dev navigator */}
      <div className="fixed left-4 top-4 z-[200] flex flex-col gap-1 rounded-xl border border-border bg-white/95 p-2 shadow-xl backdrop-blur">
        <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
          Stack:&nbsp;
          <span className="text-foreground">
            {stack.length === 0 ? "home" : stack.join(" → ")}
          </span>
        </div>
        {(Object.keys(SCREEN_LABELS) as Screen[]).map((id) => {
          const isActive = stacksEqual(NAV_TARGETS[id], stack);
          return (
            <button
              key={id}
              type="button"
              onClick={() => goTo(id)}
              className={`min-w-[200px] rounded-md px-3 py-1.5 text-left text-xs font-medium transition-colors ${
                isActive
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted text-foreground hover:bg-accent"
              }`}
            >
              {SCREEN_LABELS[id]}
            </button>
          );
        })}
      </div>
    </div>
  );
}
