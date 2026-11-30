# DevKit UX/UI Audit & Redesign

**Status:** Active implementation record

**Reviewed baseline:** user-supplied DevKit Master Spec v1.2.3 and UX/UI Redesign Brief

**Repository baseline:** current working branch `feat/worker-credential-onboarding`

**Scope:** implemented renderer pages and shared application shell

**Evidence:** source inspection, domain-contract review, focused Vitest coverage and TypeScript validation. A manual packaged-app visual walkthrough and screenshot comparison have not yet been performed.

## 1. Product and implementation inventory

DevKit's current renderer is a compact desktop workspace, not yet the complete product surface described by Product Vision. The navigation must expose implemented capabilities without inventing empty sections.

| Area | Current status | Current implementation |
|---|---|---|
| Application Shell | Implemented | Sidebar, page container, global command palette |
| Overview / Home | Implemented | Workspace status, tool search, featured and recent tools |
| Services | Implemented | DevKit Runtime services, MCPWorkers Manager, API connection and Worker Instances |
| MCP & Integrations | Implemented | MCP catalogue and saved connection workflows |
| Storage | Implemented | Local folder / Obsidian and Karakeep connection status |
| Developer Tools | Implemented | Tools catalogue, Project-to-Markdown and XMind-to-Markdown |
| Settings | Implemented | Application and integration settings |
| Projects & Workflow | Unavailable as a dedicated workspace page | No standalone Projects/Workflow route in the current renderer |
| Skills Library | Unavailable as a dedicated page | No standalone Skills Library route |
| Vault / Secrets | Partial | KeePassXC-backed secret references are used by integration workflows; no standalone Vault page |
| Inspector / Monitoring | Unavailable as dedicated pages | No standalone Inspector or Monitoring route |
| AI workspace | Partial / external | Multi-AI Aggregator remains a launch-only integration; no dedicated AI workspace page |

No placeholder navigation entries were added for unavailable areas.

## 2. Confirmed findings and implementation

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

### P2 — Technical metadata was too prominent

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
| P1 | Services | The service registration form exposes process-level behavior and forceful Windows Job Object shutdown details inline | Move implementation details to contextual help / Advanced details; preserve explicit warning before registration |
| P1 | Documentation | The uploaded UX brief references Master Spec v1.1.1, the reviewed user-supplied spec is v1.2.3, while the repository documentation index still links v1.2.2 | Reconcile the canonical spec file and inbound links without overwriting the archived historical copy |
| P2 | Overview | Overview is currently a small status-and-tools landing page, not a full workspace activity view | Add only real events and project/workflow information when corresponding APIs exist |
| P2 | MCP & Integrations | Library discovery, saved connections, trust and runtime ownership need a page-level IA review | Review actual routes, schemas and connection states before regrouping |
| P2 | Storage | Provider connection status and read-only boundaries need a consistent provider hierarchy | Review actual provider contracts and empty/error states |
| P2 | Settings | Settings grouping and duplicate configuration surfaces need a focused review | Inventory settings sections and IPC ownership before moving fields |
| P2 | Global interactions | Command palette, confirmation dialogs, loading and error feedback need cross-page consistency review | Add reusable patterns only where multiple pages demonstrate the same need |
| P2 | Responsive | Current unit tests do not prove real layout behavior at multiple Electron window sizes | Perform manual or Playwright visual checks at wide, medium and narrow desktop sizes |
| P3 | Design system | Core CSS variables exist, but semantic status colors and shared layout tokens are not consistently centralized | Consolidate after the state vocabulary and page-level patterns are accepted |
| P3 | Visual polish | Generic cards have hover treatment even when the card itself is not interactive | Limit hover elevation to interactive cards and controls |

## 6. Verification completed

- Sidebar component tests: **3 passed**.
- Services page tests: **20 passed**.
- Combined focused tests: **23 passed**.
- Full repository suite: **579 passed, 1 skipped across 57 files**.
- ESLint: passed.
- TypeScript `tsc --noEmit`: passed.
- Production build: passed, including Windows native process-control integration and fault-injection checks.

Not yet performed:
- packaged or installed E2E;
- manual visual review and screenshot comparison at multiple window sizes;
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
- Existing modified and untracked files were preserved; no reset, clean, stash, commit or push was performed.

## 8. Next implementation order

1. Complete Services interaction/state review, especially service registration, destructive actions and error recovery.
2. Review Overview, MCP & Integrations and Storage against their actual data contracts.
3. Consolidate semantic status tokens and reusable interaction patterns based on repeated use.
4. Review Settings and developer utilities.
5. Perform multi-size visual, keyboard and packaged-app validation.
6. Update the roadmap only when a bounded UX stage is accepted.

The next changes should continue as small, verified vertical slices. This report is an active audit record; it does not mark the product-wide redesign complete.
