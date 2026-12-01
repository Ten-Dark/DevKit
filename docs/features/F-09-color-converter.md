# F-09 — Color Converter & Palette

**Status:** Implemented — MVP locally verified; [PR #24 open](https://github.com/Ten-Dark/DevKit/pull/24)
**Delivery order:** 1
**Stage:** MVP delivered; polish is deferred

## User problem

Developers and designers often need to inspect a color, enter a known value, convert it between common color models, and copy the representation required by code or design tooling. The tool should make this quick without requiring an external website.

## MVP

### Core workflow

1. Choose a color with a color picker or enter a color manually.
2. Validate the input and normalize the selected color.
3. Display equivalent **HEX**, **RGB**, and **HSL** values.
4. Copy each supported representation with a clear copy action.
5. Show a small set of basic palettes derived from or related to the selected color.

### Functional requirements

- Support color picker input and manual text input.
- Support HEX, RGB, and HSL conversion in both directions where the entered syntax is supported.
- Clearly identify invalid or unsupported input; do not silently substitute an unrelated color.
- Keep displayed formats synchronized when the source color changes.
- Provide copy actions for the supported formats and user feedback when copying succeeds.
- Include a visible color-palette area with complementary and analogous colors derived from the selected color; keep palette generation in the MVP without turning it into a full design system.

### MVP acceptance

- A user can select or enter a valid color and see its HEX, RGB, and HSL equivalents.
- Editing a supported format updates the same underlying color and all displayed formats.
- Invalid input is identified and does not corrupt the last valid selection.
- Each format can be copied independently.
- Basic palette colors are displayed consistently with the selected color.

## Implemented behavior and local verification

- Native color picker with a live selected-color preview.
- Synchronized HEX, RGB and HSL fields; accepted input is normalized to uppercase six-digit HEX and integer RGB/HSL display values.
- Supported input: `#RGB`, `#RRGGBB`, bare 3/6-digit hexadecimal, `rgb(r, g, b)` with integer channels in the 0–255 range, and `hsl(h, s%, l%)` with hue normalization and saturation/lightness in the 0–100 range.
- Alpha forms (`rgba()` / `hsla()`), named CSS colors, percentage RGB channels and eight-digit HEX are explicitly unsupported and rejected.
- Invalid drafts remain visible with an error message while the last valid selected color remains active; copy actions copy the last valid canonical value, not invalid draft text.
- Four selectable swatches: selected color, analogous −30°, analogous +30° and complementary +180°.
- Clipboard success and failure feedback; keyboard-accessible native inputs and swatch buttons.

**Local acceptance evidence (2026-12-01, Windows 11 x64):** 600 tests passed and 1 environment-dependent test was skipped across 60 files; all 13 F-09 focused tests passed. Full ESLint, TypeScript `tsc --noEmit`, production build and Windows native process-control checks passed. Dev Electron E2E passed 5/5; packaged Electron E2E passed 6/6; development and packaged MCPWorkers sidecar smoke tests passed; ASAR validation passed with 7,116 files. No GitHub Actions run was initiated. Manual visual review at multiple window sizes and formal WCAG conformance testing remain outstanding.

## Polish

Prioritize improvements after the core converter is accepted:

1. **Correctness & Reliability:** broaden syntax coverage and add conversion edge-case coverage.
2. **UX & Accessibility:** keyboard-friendly picker/input, clear validation and copy feedback, accessible contrast for controls.
3. **Accessibility:** WCAG contrast checker for foreground/background pairs, including ratio and pass/fail guidance for relevant WCAG text criteria.
4. **Palettes:** additional harmony modes, shade/tint generation and practical palette copying/export.
5. **Formats:** add other color formats only where there is a clear use case (for example, CSS color functions or alpha-aware notation).

## Out of scope for MVP

- Full design-token management.
- Saving or syncing user libraries.
- Advanced gradient editor.
- Bulk conversion of design files.

## Risks and notes

- Define rounding and precision rules consistently for RGB/HSL display.
- Be explicit about supported HEX shorthand and alpha syntax; avoid ambiguous parsing.
- Contrast results must state the WCAG criterion and must not imply that color contrast alone guarantees overall accessibility.
