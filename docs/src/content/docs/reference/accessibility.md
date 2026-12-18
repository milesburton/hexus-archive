---
title: Accessibility
description: How the site meets WCAG 2.2 AA, and how that is tested.
---

The target is [WCAG 2.2](https://www.w3.org/TR/WCAG22/) level AA, while keeping the look of the
original Hexus forum.

## What the site does

- **Structure.** Every page has `header`, `nav` (main and breadcrumb), `main` and `footer` landmarks,
  one `h1`, and headings in order. Boards, threads and members are real tables with column headers.
  Each post is an `article` named after its author.
- **Keyboard.** A "Skip to main content" link comes first. Everything is a link, button or form
  control, so it works with a keyboard; focus is shown with a thick yellow and black outline.
- **Screen readers.** All form fields have labels; hints and errors are linked with
  `aria-describedby` and errors are announced (`role="alert"`). The current tab, breadcrumb and page
  number are marked with `aria-current`. Icon-only and repeated buttons ("Edit", "Delete") carry
  hidden text saying which post they act on. Decorative emoji are hidden.
- **Colour and text.** Every text colour has at least 4.5:1 contrast with its background. Links in
  text are underlined, not shown by colour alone. Sizes are in `rem`, so browser text size settings
  work, and the layout reflows to one column on narrow screens.
- **Language and time.** Pages declare `en-GB`; dates use `<time>` with a machine-readable value.
- **No surprises.** No JavaScript, animation, auto-playing media or time limits.

## How it is tested

| Test | Checks |
| --- | --- |
| `test/a11y.test.ts` | Runs [axe-core](https://github.com/dequelabs/axe-core) with the WCAG 2.0, 2.1 and 2.2 A/AA and best-practice rules on every page type, as a visitor and as an administrator. Also checks the skip link, single `h1`, landmarks and `aria-current`. |
| `test/contrast.test.ts` | Computes the WCAG contrast ratio of every text and background pair in the stylesheet (axe cannot measure colour without a real browser). |

Automated tools catch around a third of problems. Before big layout changes, also try the site with
a keyboard only, with a screen reader (NVDA or VoiceOver) and at 200% and 400% zoom.
