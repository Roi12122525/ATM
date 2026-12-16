---
name: ATM — Anani Thop Model
description: A card-based storefront connecting clothing with body, spirit, and identity.
colors:
  primary: "#1748c8"
  primary-hover: "#10369a"
  ink: "#171717"
  paper: "#f7f7f7"
  white: "#ffffff"
  canvas: "#ededed"
  line: "#bdbdbd"
  muted: "#505050"
  promo: "#a00024"
typography:
  display:
    fontFamily: "VT323, monospace"
    fontSize: "clamp(3.2rem, 6vw, 5.2rem)"
    fontWeight: 400
    lineHeight: 0.9
    letterSpacing: "-0.025em"
  body:
    fontFamily: "Atkinson Hyperlegible, Arial, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.6
  label:
    fontFamily: "Atkinson Hyperlegible, Arial, sans-serif"
    fontSize: "0.8rem"
    fontWeight: 700
    letterSpacing: "0.12em"
rounded:
  square: "0px"
spacing:
  sm: "8px"
  control: "12px"
  md: "16px"
  lg: "24px"
  section: "48px"
  spacious: "64px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.white}"
    typography: "{typography.display}"
    rounded: "{rounded.square}"
    padding: "10px 15px"
    height: "48px"
  button-primary-hover:
    backgroundColor: "{colors.primary-hover}"
  input-search:
    backgroundColor: "{colors.white}"
    textColor: "{colors.ink}"
    rounded: "{rounded.square}"
    padding: "12px 14px"
    height: "46px"
  navigation:
    backgroundColor: "{colors.white}"
    textColor: "{colors.ink}"
    height: "70px"
  story-index:
    backgroundColor: "{colors.white}"
    textColor: "{colors.ink}"
    rounded: "{rounded.square}"
    padding: "10px"
  story-card:
    backgroundColor: "{colors.white}"
    textColor: "{colors.ink}"
    rounded: "{rounded.square}"
    padding: "clamp(22px, 5vw, 58px)"
  product-card:
    backgroundColor: "{colors.white}"
    textColor: "{colors.ink}"
    rounded: "{rounded.square}"
    padding: "17px"
---

# Design System: ATM — Anani Thop Model

## Overview

**Creative North Star: "Le récit en cartes liées"**

The storefront treats ATM as a story visitors can browse, not a generic fashion campaign. The supplied metallic ATM mark leads the brand lockup; a compact, windowed card stack and visible contents rail make the brand's philosophy tangible while keeping the live collection and shopping actions close at hand.

The visual language is deliberately tactile and high-contrast: typewriter-like display lettering, a legible humanist sans, stippled paper, square black frames, and a single vivid blue for active navigation and primary actions. The selected blue is a functional accent within an otherwise near-monochrome world.

This direction is implemented on the homepage over shared legacy styles. It governs new public storefront work; account, product-detail, and administration screens have not yet been brought into the same visual system.

**Key Characteristics:**
- Linked editorial cards with visible navigation.
- The supplied metallic ATM mark paired with a clear wordmark.
- Stippled grayscale surfaces, square frames, and restrained depth.
- Pixel-inspired display type paired with accessible body typography.
- Blue reserved for the current route, focus, and primary action.

## Colors

The palette stays near-monochrome so that story, product records, and clear actions remain the focus.

### Primary
- **Signal Blue**: The collection CTA, active story links, keyboard focus, and selected category states.
- **Deep Signal Blue**: Hover and pressed feedback for primary actions and links.

### Neutral
- **Screen Ink**: Main text, window bars, card outlines, and high-contrast controls.
- **Paper White**: Story and product card surfaces.
- **Soft Paper**: Welcome card surface and pale content regions.
- **Stipple Field**: The page canvas, subtly patterned rather than a flat white.
- **Frame Gray**: Dividers and quiet card boundaries.
- **Reading Gray**: Supporting text that remains distinct from the main ink.

### Semantic
- **Promo Crimson**: Product promotion labels only; do not use as a second general-purpose brand accent.

**The One Action Accent Rule.** Use blue to identify an active state or a clear next action, not as background decoration.

## Typography

Display text uses the self-hosted VT323 face; body copy and supporting labels use self-hosted Atkinson Hyperlegible. Keep this pairing consistent: expressive headings should never make product details or long-form story copy harder to read.

- **Display** uses regular weight, compact line height, and responsive sizing for the ATM wordmark, headlines, card titles, and window chrome.
- **Body** uses Atkinson Hyperlegible with relaxed leading for descriptions, navigation, product data, and the founder's story.
- **Labels** use a stronger sans weight and restrained tracking for compact metadata.

**The Readability Before Texture Rule.** Pixel character belongs in headings and short labels; paragraphs, prices, and form controls stay in the humanist sans.

## Layout

The homepage begins with a shallow global header and a bordered stack window. At wide widths the stack pairs a story index with the welcome card and, when live catalogue data exists, a product preview. Below it, the story cards, new arrivals, collection filters, and contact action remain in a single clear vertical journey.

The collection uses four columns on wide screens, three below 1050px, two below 750px, and one below 480px. At mobile widths, the story indexes become horizontally scrollable rails, filters stack vertically, and the welcome card and product preview stack rather than compressing into narrow columns. Main containers use the observed 1280–1440px maximum widths and generous side gutters.

**The Catalogue Stays Reachable Rule.** Keep a direct collection route in the first stack and preserve browsing controls as the visitor moves through the story.

## Elevation & Depth

Depth is structural rather than atmospheric: crisp borders frame windows and story cards; restrained shadows lift the primary stack and product tiles from the stippled canvas. Avoid glow, glass effects, and soft floating panels.

- The main stack uses a firm, diffuse shadow (0 14px 32px at 13% black).
- Product cards use a lighter shadow (0 8px 20px at 10% black).
- The background texture is a fine dot pattern, not a photographic or noisy texture.

**The Frame, Don't Float Rule.** Establish hierarchy with a visible edge first; use shadow only to distinguish a complete panel from its surroundings.

## Shapes

Square corners are a defining part of the windowed, card-stack language. Use straight edges, thin rules, and compact rectangular controls; avoid pill-shaped buttons, rounded cards, and ornamental clipping.

- The stack and story cards use dark, clearly visible borders.
- Inputs and buttons remain rectangular, with a strong focus outline.
- Keep stipple confined to the page and selected paper surfaces.

**The Square Window Rule.** New homepage components should read as framed cards or controls, never as rounded app tiles.

## Components

- **Primary action:** A compact blue rectangular CTA with white VT323 lettering; darken on hover and retain a high-contrast visible focus ring.
- **Site navigation:** A white horizontal header with the supplied ATM mark, a clear wordmark, direct section links, and a blue cart action. On narrow screens, use the existing accessible menu toggle.
- **Story navigation:** A visible contents rail whose active entry is filled blue. Keep links native so keyboard use, URL fragments, and browser history continue to work.
- **Story card:** A white, dark-framed panel with a black title bar, a typewriter heading, and readable sans-serif paragraphs. Show one active card at a time.
- **Collection search:** A rectangular, white search field and native category/sort controls with a clear blue focus state.
- **Product card:** A square-edged white tile with a real catalogue image or the neutral ATM placeholder, concise product data, semantic promotion labels, and a full-width dark add-to-cart action.

**The Native Link Rule.** Story cards and navigation must remain operable without pointer-only behavior; preserve real anchors, visible focus, and reduced-motion support.

## Do's and Don'ts

### Do
- Do keep product names, images, prices, and availability tied to actual catalogue data.
- Do preserve the supplied ATM image asset and its aspect ratio in the site and app icons.
- Do preserve the card-stack story navigation and direct access to collection and purchase paths.
- Do use the existing self-hosted fonts and keep body text comfortably readable.
- Do honor reduced-motion preferences for card changes and scrolling.

### Don't
- Don't introduce new brand colors, gradients, or decorative illustrations without an explicit design decision.
- Don't use rounded pills, soft card corners, or a phone-shell metaphor on the homepage.
- Don't use typewriter lettering for long descriptions, prices, or form values.
- Don't redraw, recolor, or distort the supplied ATM mark.
- Don't fabricate product imagery, materials, provenance, customer proof, or fulfillment claims.
