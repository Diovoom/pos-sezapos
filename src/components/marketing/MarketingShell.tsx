import { Link, useRouterState } from "@tanstack/react-router";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import {
  ArrowUpRight,
  ArrowLeft,
  ChevronDown,
  Cookie,
  Phone,
  MessageCircle,
  X,
  ShoppingCart,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Logo } from "@/components/brand/Logo";
import { LEGAL_CONFIG } from "@/lib/legal/config";
import { dashboardUrl, marketingUrl } from "@/lib/host";
import { CookieConsent, OPEN_COOKIE_SETTINGS_EVENT } from "@/components/marketing/CookieConsent";
import { SocialLinks } from "@/components/marketing/SocialLinks";
import { WebsiteLiveChat, openWebsiteLiveChat } from "@/components/marketing/WebsiteLiveChat";
import { cn } from "@/lib/utils";
import { brandMotion, brandScrollProgress } from "@/lib/marketing-brand-motion";

type NavItem = { to: string; label: string; description?: string };

const PRODUCT_ITEMS: NavItem[] = [
  { to: "/features", label: "All features", description: "Checkout, inventory, teams and reports" },
  { to: "/features", label: "Sell", description: "Fast register and receipt workflows" },
  { to: "/features", label: "Manage", description: "Inventory, shifts and cash control" },
  { to: "/integrations", label: "Integrations", description: "Payments, messaging and hardware" },
];

const RESOURCE_ITEMS: NavItem[] = [
  { to: "/hardware", label: "Hardware", description: "Build a setup that fits your counter" },
  { to: "/security", label: "Security", description: "How SEZA protects merchant data" },
  {
    to: "/guide",
    label: "User guide",
    description: "Learn the register, inventory, shifts and reports",
  },
  { to: "/support", label: "Support", description: "Get help with your account or register" },
  { to: "/faq", label: "FAQ", description: "Answers before you get started" },
];

const MOBILE_ITEMS: NavItem[] = [
  { to: "/guide", label: "User guide", description: "How to use SEZA POS and what is included" },
  { to: "/hardware", label: "Hardware", description: "Compatibility and production updates" },
  { to: "/features", label: "All features", description: "Everything inside SEZA POS" },
  { to: "/industries", label: "Industries", description: "See how SEZA fits your business" },
  { to: "/pricing", label: "Pricing", description: "Simple monthly plans" },
  { to: "/support", label: "Support", description: "Get help from SEZA" },
  { to: "/faq", label: "FAQ", description: "Common questions and answers" },
];

const useBrowserLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

function NavDropdown({ label, items }: { label: string; items: NavItem[] }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="inline-flex h-10 items-center gap-1 rounded-full px-3 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-950 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white">
        {label}
        <ChevronDown className="size-3.5" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72 rounded-2xl p-2 shadow-xl">
        {items.map((item) => (
          <DropdownMenuItem asChild key={`${item.label}-${item.to}`} className="rounded-xl p-0">
            <Link to={item.to} resetScroll className="group block cursor-pointer px-3 py-3">
              <span className="block text-sm font-semibold text-foreground group-hover:text-primary">
                {item.label}
              </span>
              {item.description && (
                <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
                  {item.description}
                </span>
              )}
            </Link>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function MenuGlyph({ open }: { open: boolean }) {
  return (
    <span className="relative block size-5" aria-hidden="true">
      <span
        className={cn(
          "absolute left-0 top-[3px] h-0.5 w-5 rounded-full bg-current transition-all duration-300",
          open && "top-[9px] rotate-45",
        )}
      />
      <span
        className={cn(
          "absolute left-1 top-[9px] h-0.5 w-4 rounded-full bg-current transition-all duration-300",
          open && "translate-x-2 opacity-0",
        )}
      />
      <span
        className={cn(
          "absolute bottom-[3px] left-0 h-0.5 w-5 rounded-full bg-current transition-all duration-300",
          open && "bottom-[9px] -rotate-45",
        )}
      />
    </span>
  );
}

function MorphingBrand({ progress }: { progress: number }) {
  const motion = brandMotion(progress);
  return (
    <a
      href={marketingUrl("/")}
      aria-label="SEZA POS home"
      className="marketing-brand group relative block h-12 w-[156px] shrink-0 self-center overflow-hidden rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
      style={
        {
          "--brand-mark-x": `${motion.markX}px`,
          "--brand-wordmark-x": `${motion.wordmarkX}px`,
          "--brand-wordmark-opacity": motion.wordmarkOpacity,
        } as CSSProperties
      }
    >
      <span
        className="marketing-brand-mark absolute top-0 grid size-12 place-items-center"
        aria-hidden="true"
      >
        {/* Rotate only the logo's vector outline inside a stationary, transparent
            SVG. A rotated raster image can expose white compositing edges on iOS. */}
        <svg viewBox="0 0 512 512" className="size-9" aria-hidden="true" focusable="false">
          <g className="marketing-brand-icon" transform={`rotate(${motion.rotation} 256 256)`}>
            <path
              fill="#0254e4"
              d="M234 37 L276 37 L313 44 L353 60 L384 81 L216 82 L175 94 L134 122 L114 147 L100 176 L94 199 L93 232 L97 255 L106 278 L135 314 L162 330 L189 337 L313 337 L327 330 L336 317 L336 295 L320 279 L205 277 L185 270 L163 250 L152 220 L153 199 L158 184 L180 155 L215 138 L375 136 L394 128 L411 105 L436 138 L451 167 L464 209 L468 237 L467 283 L458 326 L441 366 L419 399 L391 428 L358 451 L319 468 L280 476 L248 477 L202 469 L159 451 L135 434 L320 433 L355 423 L388 402 L418 366 L432 333 L437 308 L437 278 L429 245 L416 221 L399 202 L370 184 L339 177 L222 177 L206 183 L196 197 L196 217 L201 226 L212 234 L328 236 L347 243 L366 260 L376 280 L378 292 L373 328 L363 346 L349 361 L320 376 L145 378 L122 387 L106 410 L86 387 L63 348 L50 312 L44 279 L43 240 L50 196 L65 156 L89 118 L114 91 L151 64 L192 46 Z"
            />
          </g>
        </svg>
      </span>
      <span
        className="marketing-brand-wordmark absolute top-1/2 whitespace-nowrap text-[16px] font-black tracking-[-0.035em] text-foreground"
        aria-hidden="true"
      >
        SEZA POS
      </span>
    </a>
  );
}

export function MarketingShell({ children }: { children: ReactNode }) {
  const locationHref = useRouterState({ select: (state) => state.location.href });
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const [mobileOpen, setMobileOpen] = useState(false);
  const [homeScrollProgress, setHomeScrollProgress] = useState(0);
  const shellRef = useRef<HTMLDivElement>(null);
  const [salesOpen, setSalesOpen] = useState(false);

  useBrowserLayoutEffect(() => {
    if (pathname !== "/") {
      setHomeScrollProgress(1);
      return;
    }

    let frame = 0;
    const update = () => {
      frame = 0;
      // Measure the actual page movement, not a nested scroll container's scrollTop.
      // This also works when mobile Safari scrolls the body or visual viewport.
      setHomeScrollProgress(
        brandScrollProgress(shellRef.current?.getBoundingClientRect().top ?? 0),
      );
    };
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };

    update();
    window.addEventListener("scroll", schedule, { passive: true });
    document.addEventListener("scroll", schedule, { passive: true, capture: true });
    window.visualViewport?.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule, { passive: true });
    window.visualViewport?.addEventListener("resize", schedule, { passive: true });

    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      document.removeEventListener("scroll", schedule, true);
      window.visualViewport?.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      window.visualViewport?.removeEventListener("resize", schedule);
    };
  }, [pathname]);

  useBrowserLayoutEffect(() => {
    setMobileOpen(false);
    setSalesOpen(false);

    const resetPosition = () => {
      const hash = window.location.hash.slice(1);
      if (hash) {
        const target = document.getElementById(hash);
        if (target) {
          target.scrollIntoView({ block: "start", behavior: "auto" });
          return;
        }
      }

      window.scrollTo({ top: 0, left: 0, behavior: "auto" });
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
    };

    resetPosition();
    const frame = window.requestAnimationFrame(() => {
      window.requestAnimationFrame(resetPosition);
    });
    const timers = [40, 160, 360].map((delay) => window.setTimeout(resetPosition, delay));

    return () => {
      window.cancelAnimationFrame(frame);
      timers.forEach((timer) => window.clearTimeout(timer));
    };
  }, [locationHref]);

  const openCookieSettings = () => {
    window.dispatchEvent(new Event(OPEN_COOKIE_SETTINGS_EVENT));
  };

  return (
    <div ref={shellRef} className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-[70] border-b border-slate-200 bg-white dark:border-white/10 dark:bg-slate-950">
        <div className="mx-auto grid h-[76px] max-w-7xl grid-cols-[56px_minmax(0,1fr)_56px] items-center px-2 sm:px-6 lg:grid-cols-[1fr_auto_1fr] lg:gap-3 lg:px-8">
          <div className="flex min-w-0 items-center justify-start">
            {pathname === "/" ? (
              <button
                type="button"
                className="group grid size-11 place-items-center rounded-full border border-slate-200 bg-white text-slate-900 shadow-sm transition-all hover:border-primary/40 hover:bg-primary/5 hover:text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 dark:border-white/10 dark:bg-slate-900 dark:text-white lg:hidden"
                aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"}
                aria-expanded={mobileOpen}
                onClick={() => setMobileOpen((value) => !value)}
              >
                <MenuGlyph open={mobileOpen} />
              </button>
            ) : (
              <button
                type="button"
                className="group grid size-11 place-items-center rounded-full border border-slate-200 bg-white text-slate-900 shadow-sm transition-all hover:border-primary/40 hover:bg-primary/5 hover:text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 dark:border-white/10 dark:bg-slate-900 dark:text-white lg:hidden"
                aria-label="Go back"
                onClick={() => {
                  if (window.history.length > 1) window.history.back();
                  else window.location.href = marketingUrl("/");
                }}
              >
                <ArrowLeft className="size-5" />
              </button>
            )}
            <nav className="hidden items-center gap-1 lg:flex" aria-label="Primary navigation">
              <Link
                resetScroll
                to="/hardware"
                className="inline-flex h-10 items-center gap-2 rounded-full bg-blue-50 px-3 text-sm font-semibold text-blue-700 transition-colors hover:bg-blue-100 dark:bg-blue-500/10 dark:text-blue-200 dark:hover:bg-blue-500/15"
              >
                Hardware
              </Link>
              <NavDropdown label="Product" items={PRODUCT_ITEMS} />
              <Link
                resetScroll
                to="/industries"
                className="inline-flex h-10 items-center rounded-full px-3 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white"
              >
                Industries
              </Link>
              <Link
                resetScroll
                to="/pricing"
                className="inline-flex h-10 items-center rounded-full px-3 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white"
              >
                Pricing
              </Link>
              <NavDropdown label="Resources" items={RESOURCE_ITEMS} />
            </nav>
          </div>

          <div className="flex min-w-0 items-center justify-center">
            <MorphingBrand progress={pathname === "/" ? homeScrollProgress : 1} />
          </div>

          <div className="flex items-center justify-end gap-2">
            <Button asChild size="sm" className="hidden rounded-lg px-5 lg:inline-flex">
              <a href={dashboardUrl("/dashboard")}>Login</a>
            </Button>

            <Link
              to="/hardware"
              resetScroll
              className="relative grid size-11 place-items-center rounded-full border border-slate-200 bg-white text-slate-900 shadow-sm transition-all hover:border-primary/40 hover:bg-primary/5 hover:text-primary dark:border-white/10 dark:bg-slate-900 dark:text-white lg:hidden"
              aria-label="SEZA hardware coming soon"
            >
              <ShoppingCart className="size-5" />
            </Link>
          </div>
        </div>
      </header>

      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent
          side="left"
          className="inset-0 z-[90] h-dvh w-screen max-w-none overflow-y-auto border-0 bg-white p-0 shadow-none dark:bg-slate-950 [&>button:first-of-type]:hidden"
        >
          <SheetHeader className="sticky top-0 z-10 border-b bg-white px-4 py-3 text-left dark:bg-slate-950">
            <div className="grid grid-cols-[48px_1fr_48px] items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Close navigation menu"
                className="grid size-11 place-items-center rounded-full border border-slate-200 bg-white text-slate-950 shadow-sm dark:border-white/10 dark:bg-slate-900 dark:text-white"
              >
                <MenuGlyph open />
              </button>
              <SheetTitle className="min-w-0 text-left">
                <span className="block text-base font-black tracking-tight">SEZA POS</span>
                <span className="block truncate text-xs font-normal text-muted-foreground">
                  Everything for your store
                </span>
              </SheetTitle>
              <span aria-hidden="true" />
            </div>
          </SheetHeader>

          <nav
            className="mx-auto w-full max-w-xl divide-y px-4 py-3"
            aria-label="Mobile navigation"
          >
            {MOBILE_ITEMS.map((item) => (
              <Link
                key={item.label}
                to={item.to}
                resetScroll
                onClick={() => setMobileOpen(false)}
                className="group flex min-h-[68px] items-start justify-between px-1 py-4 transition-colors hover:text-primary"
              >
                <span className="min-w-0 pr-2">
                  <span className="block text-sm font-bold">{item.label}</span>
                  {item.description && (
                    <span className="mt-1 block text-[11px] leading-4 text-muted-foreground">
                      {item.description}
                    </span>
                  )}
                </span>
                <ArrowUpRight className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-primary" />
              </Link>
            ))}
            <button
              type="button"
              onClick={() => {
                setMobileOpen(false);
                openWebsiteLiveChat();
              }}
              className="group mt-4 flex min-h-[56px] w-full items-center justify-between rounded-lg bg-blue-800 px-4 py-3 text-left text-white transition-colors hover:bg-blue-900"
            >
              <span>
                <span className="block text-sm font-bold">Contact SEZA</span>
                <span className="mt-1 block text-[11px] leading-4 text-blue-100">
                  Live support, pricing and setup help
                </span>
              </span>
              <ArrowUpRight className="size-4" />
            </button>
          </nav>

          <div className="sticky bottom-0 border-t bg-white p-5 dark:bg-slate-950">
            <Button asChild className="h-14 w-full rounded-2xl text-base font-bold">
              <a href={dashboardUrl("/dashboard")}>Login to owner dashboard</a>
            </Button>
          </div>
        </SheetContent>
      </Sheet>

      <main id="seza-page-top" tabIndex={-1}>
        {children}
      </main>

      <footer className="relative overflow-hidden border-t border-slate-200 bg-slate-950 text-white">
        <div className="relative mx-auto max-w-7xl px-6 py-14 lg:px-8 lg:py-18">
          <div className="grid gap-12 md:grid-cols-2 lg:grid-cols-[1.35fr_repeat(4,1fr)]">
            <div>
              <div className="flex items-center gap-3">
                <Logo className="size-9" alt="" />
                <div>
                  <div className="font-bold tracking-tight">SEZA POS</div>
                  <div className="text-xs text-slate-400">Everything your store needs. Working as one.</div>
                </div>
              </div>
              <p className="mt-5 max-w-sm text-sm leading-6 text-slate-400">
                Modern point-of-sale software for independent stores that need fast checkout, clear
                inventory, accountable shifts and useful reports.
              </p>
              <div className="mt-5">
                <div className="mb-2 text-xs font-semibold uppercase tracking-[0.14em] text-slate-300">
                  Follow SEZA POS
                </div>
                <SocialLinks tone="dark" />
              </div>
            </div>

            <FooterColumn
              title="Product"
              links={[
                { to: "/guide", label: "User guide" },
                { to: "/hardware", label: "Hardware compatibility" },
                { to: "/features", label: "Features" },
                { to: "/industries", label: "Industries" },
                { to: "/pricing", label: "Pricing" },
                { to: "/integrations", label: "Integrations" },
              ]}
            />

            <FooterColumn
              title="Company"
              links={[
                { to: "/about", label: "About Us" },
                { to: "/contact", label: "Contact" },
                { to: "/status", label: "System status" },
              ]}
            />

            <FooterColumn
              title="Help & trust"
              links={[
                { to: "/support", label: "Support" },
                { to: "/faq", label: "FAQ" },
                { to: "/security", label: "Security" },
                { to: "/trust", label: "Trust center" },
              ]}
            />

            <div>
              <h3 className="text-sm font-bold text-white">Legal</h3>
              <p className="mt-4 text-sm leading-7 text-slate-400">
                <Link to="/legal" className="hover:text-white">Legal center</Link>,{" "}
                <Link to="/legal/terms" className="hover:text-white">Terms</Link>,{" "}
                <Link to="/legal/privacy" className="hover:text-white">Privacy</Link>,{" "}
                <Link to="/legal/$slug" params={{ slug: "cookies" }} className="hover:text-white">Cookies</Link>,{" "}
                <Link to="/legal/refund" className="hover:text-white">Refunds</Link>,{" "}
                <Link to="/legal/$slug" params={{ slug: "accessibility" }} className="hover:text-white">Accessibility</Link>
              </p>
            </div>
          </div>

          <div className="mt-12 grid gap-4 border-t border-white/10 pt-6 text-xs text-slate-400 md:grid-cols-[1fr_auto] md:items-center">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <span>© {new Date().getFullYear()} SEZA Technologies Inc. All rights reserved.</span>
              <a
                href={`mailto:${LEGAL_CONFIG.supportEmail}`}
                className="transition-colors hover:text-white"
              >
                {LEGAL_CONFIG.supportEmail}
              </a>
              <a href={`tel:${LEGAL_CONFIG.phone}`} className="transition-colors hover:text-white">
                {LEGAL_CONFIG.phoneDisplay}
              </a>
            </div>
            <button
              type="button"
              onClick={openCookieSettings}
              className="inline-flex items-center gap-2 justify-self-start rounded-lg border border-white/10 px-3 py-2 transition-colors hover:border-white/25 hover:text-white md:justify-self-end"
            >
              <Cookie className="size-3.5" /> Cookie settings
            </button>
          </div>
        </div>
      </footer>

      {pathname === "/" && (
        <>
          <button
            type="button"
            onClick={() => setSalesOpen(true)}
            className="fixed bottom-4 right-4 z-[65] inline-flex h-12 items-center gap-2 rounded-lg bg-blue-800 px-4 text-sm font-semibold text-white hover:bg-blue-900 sm:bottom-6 sm:right-6"
            aria-label="Contact SEZA sales"
          >
            Talk with SEZA <ArrowUpRight className="size-4" />
          </button>

          {salesOpen && (
            <div
              className="fixed inset-0 z-[95] flex items-end bg-slate-950/55 p-3 sm:items-center sm:justify-center"
              onClick={() => setSalesOpen(false)}
            >
              <section
                className="w-full max-w-lg overflow-hidden rounded-xl border border-blue-100 bg-white dark:border-blue-400/15 dark:bg-slate-950"
                role="dialog"
                aria-modal="true"
                aria-label="Contact SEZA sales"
                onClick={(event) => event.stopPropagation()}
              >
                <div className="bg-blue-800 px-6 py-6 text-white">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold text-blue-100">
                        SEZA Sales
                      </div>
                      <h2 className="mt-2 text-2xl font-black">Let us plan the right setup.</h2>
                      <p className="mt-2 text-sm leading-6 text-blue-50">
                        Get clear answers about pricing, hardware, setup, and your free trial.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSalesOpen(false)}
                      aria-label="Close contact sales"
                      className="grid size-10 shrink-0 place-items-center rounded-lg border border-white/25 hover:bg-white/10"
                    >
                      <X className="size-5" />
                    </button>
                  </div>
                </div>
                <div className="grid gap-3 p-5">
                  <a
                    href={`tel:${LEGAL_CONFIG.phone}`}
                    className="flex min-h-16 items-center gap-4 rounded-lg border border-slate-200 px-4 py-3 transition-colors hover:border-blue-300 hover:bg-blue-50 dark:border-white/10 dark:hover:bg-blue-500/10"
                  >
                    <span className="grid size-8 shrink-0 place-items-center text-blue-700 dark:text-blue-200">
                      <Phone className="size-5" />
                    </span>
                    <span>
                      <span className="block text-sm font-black">Call sales</span>
                      <span className="block text-xs text-muted-foreground">
                        {LEGAL_CONFIG.phoneDisplay}
                      </span>
                    </span>
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      setSalesOpen(false);
                      openWebsiteLiveChat();
                    }}
                    className="flex min-h-16 items-center gap-4 rounded-lg border border-slate-200 px-4 py-3 text-left transition-colors hover:border-blue-300 hover:bg-blue-50 dark:border-white/10 dark:hover:bg-blue-500/10"
                  >
                    <span className="grid size-8 shrink-0 place-items-center text-blue-700 dark:text-blue-200">
                      <MessageCircle className="size-5" />
                    </span>
                    <span>
                      <span className="block text-sm font-black">Chat with SEZA</span>
                      <span className="block text-xs text-muted-foreground">
                        Ask a question without leaving the page
                      </span>
                    </span>
                  </button>
                  <a
                    href="/contact#message-us"
                    onClick={() => setSalesOpen(false)}
                    className="flex min-h-16 items-center gap-4 rounded-lg border border-slate-200 px-4 py-3 transition-colors hover:border-blue-300 hover:bg-blue-50 dark:border-white/10 dark:hover:bg-blue-500/10"
                  >
                    <span className="grid size-8 shrink-0 place-items-center text-blue-700 dark:text-blue-200">
                      <ArrowUpRight className="size-5" />
                    </span>
                    <span>
                      <span className="block text-sm font-black">Request a consultation</span>
                      <span className="block text-xs text-muted-foreground">
                        Tell us what kind of store you run
                      </span>
                    </span>
                  </a>
                </div>
              </section>
            </div>
          )}
        </>
      )}

      <WebsiteLiveChat />
      <CookieConsent />
    </div>
  );
}

function FooterColumn({
  title,
  links,
}: {
  title: string;
  links: Array<{ to: string; label: string }>;
}) {
  return (
    <div>
      <div className="text-sm font-semibold text-white">{title}</div>
      <ul className="mt-4 space-y-2.5 text-sm text-slate-400">
        {links.map((link) => (
          <li key={`${title}-${link.to}-${link.label}`}>
            <Link to={link.to} resetScroll className="transition-colors hover:text-white">
              {link.label}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
