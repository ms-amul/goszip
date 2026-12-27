# Goszip Design System

Source specification: [UX.md](file:///c:/Users/rajgo/Documents/Play%20Ground/chatroom/docs/UX.md)

## Visual Direction

Goszip uses an **Atmospheric Frosted Glass + Minimal Editorial** visual language built around two semantic themes switched cleanly via `data-theme`:

1. **Light — Warm Frost (`html[data-theme="light"]`)**:
   - Background & Atmosphere: `#F4F2EE` warm alabaster with soft editorial radial wash (`--background-atmosphere`)
   - Surfaces: `#FFFFFF` (`--surface-primary`), `#F8F7F4` (`--surface-secondary`), `rgba(255, 255, 255, 0.74)` translucent glass (`--glass-bg`)
   - Typography: `#191919` (`--text-primary`), `#686868` (`--text-secondary`), `#929292` (`--text-muted`)
   - Accents & CTAs: `#E87545` coral accent (`--accent`) & `#E87545` primary CTA with `#FFFFFF` label (`--cta-bg` / `--cta-text`)

2. **Dark — Midnight Glass (`:root`)**:
   - Background & Atmosphere: `#0B0D12` deep charcoal with ambient indigo/slate radial glow (`--background-atmosphere`)
   - Surfaces: `#171B24` (`--surface-primary`), `#202532` (`--surface-secondary`), `rgba(23, 27, 36, 0.78)` translucent glass (`--glass-background`)
   - Typography: `#F4F5F8` (`--text-primary`), `#A8AFBD` (`--text-secondary`), `#737C8B` (`--text-muted`)
   - Accents & CTAs: `#6890D8` muted steel-blue accent (`--accent`) & `#547CC7` primary CTA with `#FFFFFF` label (`--cta-bg` / `--cta-text`)

Compatibility aliases (`--gz-surface`, `--gz-surface-2`, `--gz-accent-1/2/3`, `--gz-border`, `--gz-muted`) map cleanly to the core semantic variables in `src/app/globals.css`.

## Surface Hierarchy & Rendering Performance

To balance editorial glass depth with crystal-clear readability and `60fps` mobile scrolling:

- **Solid Sidebars, Header Pills, Modals & Popovers**: `.chat-sidebar`, `.sidebar-lifted-card` (`0.90–0.95` opacity, `contain: layout style`, zero `backdrop-filter`), `.chat-footer-dock`, `.ios-glass-pill` (floating room/DM header pills, housing the mobile sidebar drawer trigger and room/peer header), `.notification-pill`, `.reply-actions` (squarish elevated message action popover), `.ios-glass-panel`, sticky `.ios-glass-panel-header`, and `.ios-glass-popover` (including `+` share menu, Live gear menus, theme picker, and notifications) use crisp surfaces (`--surface-primary` / `--surface-secondary` / `--surface-elevated`) with solid message bubbles (`--bubble-sent-bg`, `--bubble-received-bg`) so underlying scrolled text and chat backgrounds never bleed through.
- **Composer & Thread Chrome**: `ChatComposer` places a centered `48px` (`h-12 w-12`) rounded Send button outside `.ios-glass-composer` (cross-fading `ArrowUp` → `SendHorizontal` when `draft.trim()` is active), smoothly collapses the `+` trigger while typing (`draft.length > 0`), shows the character counter above the box only when nearing the 2000-character limit (`>= 1750`), and `.chat-thread-scroll-fade` softly fades scrolled messages beneath the floating header pills.
- **Blurred Modal Scrims**: `.profile-overlay` dims behind dialogs (`--modal-backdrop-bg`, desktop `blur(10px)` without animated opacity fade or nested mobile `backdrop-filter` passes inside scrolling `ProfileModal` cards, preventing mobile GPU flicker).
- **Thread, Image & Chunk Optimization**: `.msg-row-opt` applies `content-visibility: auto; contain-intrinsic-size: auto 68px;` on message items; `SmartImage` routes any non-GIF `https://` URL (including user-provided PFPs) through Next.js AVIF/WebP resizing (`/_next/image` with automatic passthrough fallback on strict hosts); `ChatSidebar` renders contacts in progressive chunks (`35` per batch); `HomePage` defers 3D `ReferenceGlobe` hydration until idle after initial paint and stacks `.goszip-live-collage` 1-card-per-row on mobile; `GiphyPickerModal` uses `min-w-0` + wrapping mood tags (`flex-wrap`) so narrow screens never overflow horizontally; and slow global CSS attribute selectors (`[class*="bg-[#..."]`) are strictly banned.
- **Chat Wallpapers & Weather Depth Layers**: Default chat backgrounds use cached SVG patterns (`public/bg/whatsapp-light.svg`, `whatsapp-dark.svg`) with optional admin-configured HTTPS occasion URLs, while `SidebarWeatherBackdrop` (with `src/app/styles/weather.css` dynamically loaded only when `preset !== 'none'`) renders GPU-only cached dark and light-tuned SVG weather presets (`sunshine`, `snowfall`, `rainfall`, `thunderstorm`, `cloudy`) across the full sidebar (`clip-path: inset(0 round 0 16px 16px 0)`) and as a `z-[1]` depth layer over chat wallpapers.
- **CTA Contrast**: Accent CTAs (`.ios-send-btn`, Live room primary buttons) inherit `--cta-bg` + `--cta-text: #FFFFFF` consistently across both themes.

## Six Architectural Pillars (Site-Wide)

1. **Visual Hierarchy**: Clear elevation steps (`--background` → `--surface-primary` → `--surface-secondary` → `--surface-elevated`) and unmistakable primary CTA contrast.
2. **8-Point Grid**: Formal spacing tokens (`--space-1: 4px`, `--space-2: 8px`, `--space-4: 16px`, `--space-6: 24px`, `--space-8: 32px`, `--space-12: 48px`, `--space-16: 64px`) in `src/app/globals.css`.
3. **Type Scale**: Harmonious scale (`--type-micro` `11px` through `--type-display` `clamp(2.5rem, 6vw, 4.75rem)`) with `.gz-type-display`, `.gz-type-h1`, `.gz-type-h2`, `.gz-type-body`, and `.gz-type-caption` utilities.
4. **Full-Bleed Hero**: Edge-to-edge full-bleed hero framing on `/` and atmospheric full-viewport entry surfaces on `/chat` and `/live`.
5. **Layered Glass**: Specular `1px` top highlights (`--glass-highlight`) and calibrated surface layering without blurring scrolling containers.
6. **Ambient Light**: Theme-aware radial atmospheric washes (`--background-atmosphere` and `.gz-ambient-light`) across Home, Auth, Chat, Live, and Admin.

## Typography & Layout

- UI Sans: `Geist`, `Plus Jakarta Sans`, system UI fallback.
- Display accent serif: `Fraunces` for editorial headlines on landing/onboarding surfaces.
- Mobile inputs maintain `16px` font size (`text-base sm:text-sm`) with `--chat-vh` and `--chat-top` `visualViewport` synchronization so soft keyboards never zoom or hide typed messages.
- Gender rings (`UserAvatar`): `male` sky-blue gradient, `female` pink gradient, unset/neutral/other `--accent` tint, auto-thinning inside room threads (`.avatar-ring-thin`).
- Accessibility: All interactive controls provide visible keyboard focus rings (`.gz-accent-ring`), semantic roles (`role="alertdialog"`, `aria-modal`, `aria-live`), and `prefers-reduced-motion` guards.
