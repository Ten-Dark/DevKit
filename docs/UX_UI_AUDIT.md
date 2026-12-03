# DevKit UX/UI Audit & Redesign

**Status:** Active implementation record

**Reviewed baseline:** DevKit Master Spec v1.2.5 and the user-supplied UX/UI Audit & Redesign Brief

**Repository baseline at last audit update:** origin/main at c31c5e8. F-09 was subsequently merged into main on 2026-12-01 (b6fb706); audit findings remain scoped to the inspected baseline unless explicitly updated.

**Scope:** product-wide UX/UI direction and inventory; implementation findings are evidence-based and limited to currently implemented renderer pages, shared shell and real domain contracts. Planned/unavailable product areas are recorded without adding placeholder routes.

**Evidence:** source inspection, domain-contract review, focused Vitest coverage and TypeScript validation. Packaged Electron E2E is verified; a manual visual walkthrough and screenshot comparison at multiple window sizes have not yet been performed.

## 1. Product and implementation inventory

DevKit's current renderer is a compact desktop workspace, not yet the complete product surface described by Product Vision. The navigation must expose implemented capabilities without inventing empty sections.

| Area | Current status | Current implementation |
|---|---|---|
| Application Shell | Implemented | Sidebar, page container, global command palette |
| Overview / Home | Implemented | Workspace status, tool search, featured and recent tools |
| Services | Implemented | DevKit Runtime services, MCPWorkers Manager, API connection and Worker Instances |
| MCP & Integrations | Implemented | MCP catalogue and saved connection workflows |
| Storage | Implemented | Local folder / Obsidian and Karakeep connection status |
| Developer Tools | Implemented | Tools catalogue, Project-to-Markdown, XMind-to-Markdown and F-09 Color Converter & Palette |
| Settings | Implemented | Application and integration settings |
| Projects & Workflow | Unavailable as a dedicated workspace page | No standalone Projects/Workflow route in the current renderer |
| Skills Library | Unavailable as a dedicated page | No standalone Skills Library route |
| Vault / Secrets | Partial | KeePassXC-backed secret references are used by integration workflows; no standalone Vault page |
| Inspector / Monitoring | Unavailable as dedicated pages | No standalone Inspector or Monitoring route |
| AI workspace | Partial / external | Multi-AI Aggregator remains a launch-only integration; no dedicated AI workspace page |

No placeholder navigation entries were added for unavailable areas.

## 2. Confirmed findings and implementation

### Product-wide UX requirements adopted from the redesign brief

The redesign is structural and interaction-focused, not a cosmetic reskin. The accepted principles are:

- Prefer user-facing product concepts over internal adapters, IDs and implementation terminology.
- Use progressive disclosure: keep primary status and actions visible; move diagnostic metadata into Advanced details.
- Keep terminology and semantic states consistent while preserving separate connection, process, ownership and health dimensions.
- Make resource ownership and the consequences/scope of lifecycle actions explicit.
- Do not invent routes, metrics, statuses, capabilities or domain relationships for visual completeness.
- Keep the interface responsive, keyboard-operable and readable; visible focus, accessible labels and status text are required. Do not claim formal WCAG conformance without a dedicated audit.
- Prefer the established dark graphite visual direction with restrained burgundy/red-purple accents (reference `#74162e`), subtle elevation and no aggressive neon or excessive blue fills.
- Optimize for responsiveness and useful information density; avoid decorative effects that obscure status or slow interaction.

The audit scope includes Application Shell, Overview, Services, MCP & Integrations, Storage, authentication/credentials, AI integration, Tools, Settings, global search/dialogs/forms and all loading/empty/error states. Each domain is classified as implemented, partial, planned or unavailable based on the actual repository.

### P1 — Product identity and navigation

**Evidence:** the sidebar rendered the product as "Dev Toolbox", and navigation items were generic clickable `div` elements with a manually implemented keyboard handler. The sidebar remained 260 px wide at all window sizes.

**Resolution in this slice:**
- Changed the in-app brand and document title to **DevKit**.
- Grouped only implemented destinations into Workspace, Infrastructure, Developer tools and Preferences.
- Replaced role-based clickable `div` elements with native buttons.
- Added accessible navigation naming, `aria-current="page"`, visible focus behavior and title labels for compact navigation.
- Added compact icon-only navigation at narrow desktop widths.

**Compatibility note:** the Electron Builder `productName` and `appId` were deliberately not changed. They can affect installer identity, update behavior and existing installation paths; changing them requires a separate migration/release decision.

### P1 — MCPWorkers Manager appeared as a duplicate Runtime service

**Evidence:** Services rendered a dedicated MCPWorkers Manager panel and also rendered the Runtime registry entry with ID `mcpworkers-manager` in the generic Runtime services grid. Worker Instances were already discovered separately through MCPWorkers API v1.

**Contract review:** the Manager is a workspace component supervised by DevKit Runtime. MCPWorkers owns Worker Definitions, Worker Instances and their lifecycle. Manager lifecycle and Worker lifecycle are separate. Manager startup does not start Worker Instances.

**Resolution in this slice:**
- Added one MCPWorkers platform group.
- Kept Manager availability and Runtime ownership in the Manager section.
- Nested authenticated API connection and Worker Instance cards under the same platform group.
- Excluded only the dedicated `mcpworkers-manager` Runtime record from the generic service-card list; the record remains in Runtime data and is still used by Runtime operations and service-name resolution.
- Recalculated generic Runtime counters against the collection actually displayed.
- Kept Worker lifecycle actions routed through MCPWorkers API v1.
- Did not change backend domain models, Runtime adapters, Manager lifecycle or Worker lifecycle.

### P1 — MCPWorkers Tool Router is a separate data-plane resource

**Evidence:** MCPWorkers Tool Router v1 was accepted as a standalone loopback process after the Services Hub slice. It reads Worker metadata through the Manager's read-only API client and routes MCP requests directly to authenticated Worker HTTP endpoints. It is not part of Manager API v1 and does not own Worker lifecycle.

**UX consequence:** the current Services Hub does not yet expose Tool Router status or connection state. When an approved DevKit integration exists, represent Tool Router as a distinct data-plane service inside the MCPWorkers platform group. Do not render it as a Worker Instance or imply that Manager availability proves Router availability. Keep Manager process/connection state, Worker health and Router availability separate.

**Implementation boundary:** no DevKit process launch, caller-token provisioning or MCP client integration is accepted yet. This is a documented follow-up, not a claim that the current UI already supports Tool Router.



**Evidence:** the primary Worker cards displayed priority and raw capability strings; the Manager panel exposed the full data-root path and API endpoint in its default view.

**Resolution in this slice:**
- Moved Manager endpoint and data-directory values into native Advanced details disclosures.
- Moved Worker instance ID, priority and verified capabilities into Advanced details.
- Humanized runtime, health and role state strings for the primary view.
- Kept user-relevant runtime state, health state and enabled state visible.

### P2 — Empty state and summary wording did not reflect the visible collection

**Evidence:** the summary counted every Runtime registry record while the page also presented MCPWorkers as a separate dedicated platform. The empty state described the entire page as empty even though the Manager panel could be available.

**Resolution in this slice:**
- Generic counters now count only the generic Runtime service cards.
- The empty state now describes the absence of additional Runtime services and explicitly notes that MCPWorkers is represented above.

### P2 — Developer Tools: F-09 Color Converter & Palette

**Implementation:** added a focused tool page reachable from the Tools catalogue and global command palette. It supports a native color picker, synchronized HEX/RGB/HSL values, validation that preserves the last valid selection, copy feedback and four selectable analogous/complementary swatches. Alpha formats and named CSS colors are explicitly rejected rather than being parsed ambiguously.

**Verification:** 13/13 focused Vitest tests passed; full local suite, lint, TypeScript, build, development/packaged E2E and ASAR results are recorded in [the F-09 feature specification](features/F-09-color-converter.md) and section 6 below.

## 3. Information architecture

The current implemented navigation is:

- **Workspace**
  - Overview
- **Infrastructure**
  - Services
  - MCP & Integrations
  - Storage
- **Developer tools**
  - Tools
- **Preferences**
  - Settings

This is a current-state navigation, not a claim that all Product Vision domains are implemented. Dedicated Projects, Workflow, Skills Library, Vault, Inspector and Monitoring pages remain out of navigation until they have real end-to-end capability.

## 4. Services entity hierarchy

The UI now expresses the following relationship:

```text
MCPWorkers — platform
├── Manager
│   ├── API availability
│   └── Runtime ownership (DevKit-managed or external)
├── API authentication
└── Services managed by MCPWorkers
    ├── LocalMCP Worker Instance
    └── LocalMCP Tunnel Worker Instance
```

The actual Worker Instance list is data-driven. The diagram is illustrative, not a hard-coded list of installed Workers.

Separate state dimensions remain separate:
- Manager API availability;
- Manager process ownership / Runtime state;
- authenticated MCPWorkers client connection;
- each Worker Instance's runtime state;
- each Worker Instance's health state.

A reachable API is not presented as proof of authenticated access or healthy Worker Instances. External Manager attachment remains non-owning; DevKit does not offer to stop it. Manager startup does not imply Worker startup.

## 5. Prioritized remaining backlog

| Priority | Area | Finding / remaining work | Proposed action |
|---|---|---|---|
| P1 | Services | Manager and Worker status dimensions still need a consistent visual status vocabulary across all service cards and Overview | Introduce shared state presentation after auditing all current state variants and consumers |
| Resolved | Services | The service registration form exposed process-level behavior and forceful Windows shutdown details inline | Kept the forceful-stop warning visible before registration; moved execution constraints and Job Object details into a keyboard-accessible native disclosure |
| Resolved | Overview | Storage summary showed “Not connected” when both status IPC reads had failed, conflating unavailable telemetry with a confirmed disconnected state | Track Storage and Karakeep read failures separately; show “Unavailable” and a retry hint when status cannot be read, while preserving “Not connected” only when both reads succeed and return no source |
| Resolved | Documentation | The uploaded brief referenced Master Spec v1.1.1 and the audit had conflicting v1.2.2/v1.2.3 links | Canonicalized the active specification as v1.2.4, archived v1.2.3 and updated active inbound links |
| P2 | Overview | Overview is currently a small status-and-tools landing page, not a full workspace activity view | Add only real events and project/workflow information when corresponding APIs exist |
| Resolved (slice) | MCP & Integrations | Page copy implied MCPWorkers owned all MCP connections, and initial empty states appeared before Registry, saved connections and desktop integration status requests had completed | Explicitly distinguish MCPWorkers-owned LocalMCP Worker Instances from DevKit-managed saved MCP connections; show independent loading and unavailable states for the three initial data sources |
| P2 | MCP & Integrations | Broader library discovery, saved-connection, trust and runtime-ownership IA still needs a page-level review | Continue reviewing actual routes, schemas and connection states before regrouping |
| Resolved (slice) | Storage | Failed Karakeep status reads looked like confirmed disconnection; initial local-folder loading looked like a confirmed empty state; KeePassXC references had machine-specific defaults | Distinguish unavailable from disconnected, provide a status retry, show initial local-folder loading, handle refresh failures and leave credential references blank until configured |
| P2 | Storage | Provider hierarchy and broader read-only boundaries still need a consistent page-level review | Continue reviewing actual provider contracts and all empty/error states |
| P2 | Settings | Settings grouping and duplicate configuration surfaces need a focused review | Inventory settings sections and IPC ownership before moving fields |
| P2 | Global interactions | Command palette, confirmation dialogs, loading and error feedback need cross-page consistency review | Add reusable patterns only where multiple pages demonstrate the same need |
| Resolved (W0-06 visual pass) | Responsive | The prior review had not covered multiple Electron window sizes; W0-06 found a Home recent-list width overflow and a Karakeep header flex-collapse at narrow desktop widths | Added an explicit responsive Home grid/recent-list layout and Karakeep header wrapping; verified the actual Electron window at 800×600, 900×700, 1024×768 and 1280×800 |
| P3 | Design system | Core CSS variables exist, but semantic status colors and shared layout tokens are not consistently centralized | Consolidate after the state vocabulary and page-level patterns are accepted |
| P3 | Visual polish | Generic cards have hover treatment even when the card itself is not interactive | Limit hover elevation to interactive cards and controls |

## 6. Verification completed

- F-09 Color Converter & Palette: **13 focused tests passed** (7 UI tests and 6 conversion/palette utility tests); TypeScript and ESLint passed.
- Sidebar component tests: **3 passed**.
- Services page tests: **20 passed**.
- Combined focused tests: **23 passed**.
- Focused Storage and MCP & Integrations UI tests: **26/26 passed** after status semantics, ownership copy and initial loading/error-state changes.
- Full repository suite after this slice: **620 passed, 7 skipped across 60 files**.

- Focused Overview and Services UI tests: **44/44 passed** after the registration-guidance and Storage status semantics slice.
- ESLint for the touched renderer files: passed.
- TypeScript `tsc --noEmit`: passed.
- Production build: passed, including Windows native process-control integration and fault-injection checks.
- Dev Electron E2E: **5/5 passed**.
- Packaged Electron E2E: **6/6 passed**.
- MCPWorkers sidecar lifecycle smoke tests: development and packaged variants passed.
- ASAR validation: **7,116 files**, all required artifacts present.

Not yet performed:
- NSIS-installed E2E for this feature branch;
- foreground keyboard walkthrough in the packaged Electron app; the renderer-level Playwright pass is recorded below;
- formal accessibility conformance audit.

No claim of WCAG conformance is made.

## 7. Safety and scope boundaries preserved

- No backend domain model or Runtime lifecycle contract was changed by the UI slice.
- MCPWorkers Worker Instance operations remain API v1 operations.
- DevKit only stops a Manager when Runtime verifies that the current DevKit session launched and owns it.
- An externally attached Manager remains non-owning.
- No Worker Instances were started, stopped, restarted or modified during this audit.
- No Karakeep bookmark content was accessed.
- No placeholder routes or fake metrics were introduced.
- The initial audit preserved all pre-existing modified and untracked files. F-09 work is now intentionally tracked on `feat/f09-color-converter-mvp`; no reset, clean or stash operation was used.

## 8. Next implementation order

1. Complete Services destructive-action and error-recovery review; the registration-guidance issue is resolved.
2. Continue the broader MCP & Integrations and Storage IA review; the ownership, initial-loading and failed-read semantics covered by this slice are resolved.
3. Consolidate semantic status tokens and reusable interaction patterns based on repeated use.
4. Review Settings and developer utilities.
5. Complete packaged-app keyboard validation and formal accessibility review; the W0-06 multi-size visual pass is complete for the reviewed pages.
6. Update the roadmap only when a bounded UX stage is accepted.

The next changes should continue as small, verified vertical slices. This report is an active audit record; it does not mark the product-wide redesign complete.

## 9. Latest implementation slice — 2026-12-02

- Services registration now presents the forceful Windows stop behavior as a visible pre-registration warning. Low-level execution constraints are available under a native `details` disclosure; the warning itself is not hidden.
- Overview distinguishes failed Storage/Karakeep status reads from a successful read that confirms no source is connected. If one source is connected while the other read fails, the card retains the known connected source and flags the incomplete status.
- Storage shows `Unavailable` when Karakeep status cannot be read, offers a retry, handles local refresh failures, waits for initial local-folder status, and no longer pre-populates KeePassXC references with machine-specific paths.
- MCP & Integrations identifies MCPWorkers ownership narrowly as LocalMCP / LocalMCP Tunnel Worker Instances, while saved connections are explicitly DevKit-managed. Registry, saved-connection and desktop-integration initial loading and failed-read states no longer masquerade as confirmed empty results.
- No backend contracts, lifecycle operations, data ownership, or service process behavior changed.
- Verification: Home 17/17 and Services 27/27 focused tests; Storage and MCP & Integrations 26/26; full repository suite 620 passed / 7 skipped; ESLint and TypeScript passed.
- W0-06 visual verification: the actual Electron development window was reviewed at 800×600, 900×700, 1024×768 and 1280×800. Home was checked at all four sizes; Services, MCP & Integrations, Storage, Tools and Settings were inspected at the narrow 800×600 size.
- W0-06 responsive fixes: Home now uses an explicit responsive grid and a dedicated vertical Recent list; tool cards can shrink to the available column width. The Karakeep header wraps its status panel below 900 px so the base URL no longer collapses into a vertical character column.
- W0-06 renderer keyboard pass (Playwright): Tab moves through the primary navigation in order; Ctrl+K opens the command palette and focuses its search field; Escape closes it. The packaged Electron window was not forced to the foreground for synthetic keyboard input.
- Additional verification: Home 17/17 and Storage 13/13 focused tests; full `npm run check` passed with ESLint, TypeScript and 626 tests across 60 files (1 skipped). `git diff --check` passed with a line-ending normalization warning only.
- Still outstanding: destructive-action/error-recovery review across Services, broader MCP & Integrations and Storage IA review, foreground keyboard walkthrough in the packaged app, NSIS-installed E2E and formal accessibility conformance audit.
