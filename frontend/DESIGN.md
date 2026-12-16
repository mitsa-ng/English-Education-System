# Material 3 Expressive (M3E) Design Direction

Reference: https://lnkiai.github.io/m3e-canvas/projects/
Target: 英語教師教室管理與學習輔助系統 (English Education System)
Dials: ENERGY 2 / RHYTHM 2 / MOTION 2

## 1. Color Roles (M3E Purple Seed #6750A4)

All surfaces, containers, text, and borders bind to CSS variables so Light and Dark modes work identically across every screen.

### Light Mode (Default)
- primary: #6750A4
- onPrimary: #FFFFFF
- primaryContainer: #EADDFF
- onPrimaryContainer: #21005D
- secondary: #635A75
- onSecondary: #FFFFFF
- secondaryContainer: #E8DEF8
- onSecondaryContainer: #1D192B
- tertiary: #7D5260
- tertiaryContainer: #FFD8E4
- onTertiaryContainer: #31111D
- surface: #FEF7FF
- surfaceContainerLow: #F7F2FA
- surfaceContainer: #F3EDF7
- surfaceContainerHigh: #ECE6F0
- surfaceContainerHighest: #E6E0E9
- onSurface: #1D1B20
- onSurfaceVariant: #49454F
- outline: #79747E
- outlineVariant: #CAC4D0
- error: #B3261E
- onError: #FFFFFF
- errorContainer: #F9DEDC
- onErrorContainer: #410E0B
- success: #2E6A45
- successContainer: #D4F0DC
- onSuccessContainer: #0F3B20
- warning: #8B5000
- warningContainer: #FFE2BD
- onWarningContainer: #4A2800

### Dark Mode
- primary: #D2BCFC
- onPrimary: #32226F
- primaryContainer: #4C3889
- onPrimaryContainer: #E9DDFF
- secondary: #CDC1E1
- onSecondary: #342C44
- secondaryContainer: #4B425D
- onSecondaryContainer: #E9DDFD
- tertiary: #EFB8C8
- tertiaryContainer: #6C3644
- onTertiaryContainer: #FDDAE1
- surface: #141317
- surfaceContainerLow: #1C1B1F
- surfaceContainer: #201F23
- surfaceContainerHigh: #2B292D
- surfaceContainerHighest: #363438
- onSurface: #E4E1E7
- onSurfaceVariant: #C9C4D1
- outline: #938F9B
- outlineVariant: #494550
- error: #F2B8B5
- onError: #601410
- errorContainer: #8C1D18
- onErrorContainer: #F9DEDC
- success: #8CD6A4
- successContainer: #174E2D
- onSuccessContainer: #D4F0DC
- warning: #FFB968
- warningContainer: #643900
- onWarningContainer: #FFE2BD

## 2. Typography & Iconography
- Font stack: 'Roboto', 'Noto Sans TC', system-ui, -apple-system, sans-serif
- Monospace stack: ui-monospace, 'Cascadia Code', 'SF Mono', Menlo, Consolas, monospace
- Icons: Material Symbols Rounded via Google Fonts (`.msr`) or clean geometric SVG icons with matching stroke weight; active items use filled state.
- Hierarchy:
  - Hero / Page Title: 24px-32px bold, line-height 1.25
  - Section Heading: 18px-20px bold, line-height 1.35
  - Card Title / Subheading: 15px-16px semibold/bold
  - Body Copy: 14px-15px regular, line-height 1.6, onSurfaceVariant
  - UI Labels / Tabs / Buttons: 13px-14px semibold (active) / medium (inactive)

## 3. Shape Scale & Connected Groups
- Connected Button Groups & Segmented Controls:
  - Flex container with gap: 3px
  - Outer corners: pill radius (20px for 40px height, 24px for 48px height, 999px)
  - Inner adjoining corners: 8px
  - First item: `rounded-l-[20px] rounded-r-[8px]`
  - Middle item: `rounded-[8px]`
  - Last item: `rounded-l-[8px] rounded-r-[20px]`
- Segmented Accordion / List Stacks:
  - Vertical flex with gap: 3px
  - First row: top corners 24px, bottom corners 8px
  - Middle rows: 8px all corners
  - Last row: top corners 8px, bottom corners 24px
- Extended FAB: height 56px, border-radius 16px, primary fill, soft elevation shadow
- Cards: 20px standard card (`rounded-[20px]`), 28px feature card / modal (`rounded-[28px]`)
- Filled Text Inputs: height 48px-56px, border-radius 16px, `surfaceContainerHighest` fill, inset 2px `primary` focus ring
- Expressive Scalloped Badge: 12-lobed M3E SVG backdrop in `primaryContainer` with `primary` center emblem for empty states and brand header.

## 4. Layout Shell
- Outer Workspace Shell: `surfaceContainer` (`#F3EDF7` / `#201F23`)
- Desktop (>768px): Left Navigation Rail (`surfaceContainerLow`, collapsible 72px/240px, active item with `secondaryContainer` pill indicator) + Elevated Rounded Stage (`surface`, `rounded-[24px]` inside outer padding) + Top Floating App Bar
- Mobile (<=768px): Compact Top Bar + Hamburger Drawer + Fixed Bottom Navigation Bar with `secondaryContainer` pill indicator on active destination, tap targets >= 44px, zero horizontal overflow.

## 5. Motion & Micro-interactions
- Press feedback (`.m3-press`): `transition: transform 120ms cubic-bezier(0.2, 0, 0, 1)`, `:active { transform: scale(0.96); }`
- Interactive tiles (`.m3-tile`): subtle elevation/surface shift on hover, zero bounce overload
- Respect `prefers-reduced-motion: reduce`.

## 6. Hard Quality & Antislop Gates
- Zero em dash characters (`—`) anywhere in UI text or copy.
- All interactive elements >= 44px touch target, keyboard reachable (Tab/Enter/Space/Escape), visible focus rings.
- Every data view implements Loading, Empty (with M3E scalloped emblem + CTA), and Error (with retry) states.
- Both Light and Dark modes fully verified with >= 4.5:1 text contrast.
