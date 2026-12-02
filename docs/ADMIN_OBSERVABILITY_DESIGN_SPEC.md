# TemplateForge Studio Admin Observability Design Specification

**Status** — Proposed for design and engineering review  
**Target** — Merchant administration for deployed TemplateForge full-stack websites  
**Primary surface** — Observability in the generated admin portal

## 1. Purpose and product boundary

Give an operator a fast way to see where website traffic is coming from, determine whether a traffic spike needs attention, and examine the evidence behind a security alert. The primary workflow starts on a rotating globe, narrows to a region and time window, then opens traffic or security details without losing context.

The generated full-stack API already exposes merchant analytics for orders, revenue estimates, and stock. Observability requires new collection and aggregation capabilities. The browser-only Studio preview may demonstrate the interface with explicitly labeled sample data. A standalone static export requires a separately configured analytics or hosting integration to populate production observations.

Use the server-rendered or hosting-edge traffic visible to the configured collectors. The first deployment model is one exported store per installation. The installation may use its own verified proxy or CDN. The operator chooses collectors, retention, and alert recipients during setup. [Baseline BRD](BRD.txt) · [Enterprise BRD](<templateforge_studio_advanced_brd (1).txt>) · [Existing API generator](../packages/generator/src/exports.ts) · [Deployment guide](../DEPLOYMENT.md)

## 2. Navigation and operator journeys

| Proposed route | Primary task | Default content |
| --- | --- | --- |
| /admin/observability | Orient and triage | Globe, traffic KPIs, active alerts, traffic trend and ranked locations |
| /admin/observability/traffic | Explain a traffic change | Traffic, geography, referrers, route groups, latency and response classes |
| /admin/observability/security | Investigate observed security activity | Security trend, detection breakdown, affected routes and recent events |
| /admin/observability/alerts | Review and own alerts | Active queue, acknowledged alerts, history and alert detail |
| /admin/observability/settings | Configure observation | Collection status, trusted source settings, retention and alert rules |

Persist range, comparison, and country or region filters in the URL using stable geographic IDs. Browser Back restores the previous range and selection. A link to alert detail opens the alert's original evaluation window as a pinned view. A visible “Back to live” action restores the rolling window.

### Core journeys

1. **Understand distribution.** Open Overview, inspect the globe, focus a country from the map or ranking, then open Traffic with that country and time range retained.
2. **Explain a spike.** Open a warning, inspect the observed value against its threshold and baseline, then compare affected route groups, locations, error rates, and latency for the same window.
3. **Triage a security alert.** Review the detection source, confidence, observed outcome, and contributing events. Acknowledge it, assign an owner where configured, and record investigation notes through an authorized operator action.
4. **Diagnose monitoring coverage.** Select a delayed-data indicator to see collector heartbeats, last completed bucket, and affected sources. Determine which views may be incomplete before interpreting the counts.

## 3. Visual direction and layout

Use a dark observability canvas in the main design and a light theme with equivalent contrast. Reserve cyan for traffic, amber for operational warnings, and red for critical security or availability alerts. Use neutral surfaces for context. Pair status colors with text and an icon or pattern. Use a sans-serif interface face with tabular figures and a monospace style for event IDs and route templates.

| Viewport | Layout | Interaction |
| --- | --- | --- |
| Desktop, 1280 CSS px and wider | Top toolbar, KPI row, 8-column globe and 4-column insight panel within a 12-column grid. Timeline and tables below. | Globe and alert queue remain visible together. Details open in a side drawer with an addressable link. |
| Tablet, 768–1279 CSS px | Two-column KPI grid, globe across main width, insight panels below or beside it when space permits. | Tooltip becomes a tap card. Details open in a sheet or full route. |
| Phone, 320–767 CSS px | Single-column flow. Highest-severity active alert first, KPIs, map or ranked list, and compact timeline. | Use document scroll by default. A deliberate map interaction engages gestures. Details open as a full route with Back. |
 
### Overview composition

- **Toolbar** contains store name, collector health, timezone, range, previous-period comparison, and refresh control. Default range is rolling 24 hours. Offer Live 15 minutes, 1 hour, 24 hours, 7 days, 30 days, and custom range within retention.
- **KPI row** shows Page views, Sessions when measurable, Requests, and Verified blocks. Each tile includes its unit, comparison period, and a link to the underlying view. Monitoring coverage is visible alongside the values.
- **Globe panel** uses the majority of the first screen. Its header carries the metric, a rotation toggle and a Geography table action. A legend sits above the footer with data timestamp and unknown-location share.
- **Insight panel** shows up to five active alerts sorted by severity and recency, followed by the top geographic contributors. Each alert shows severity, age, rule title, and the observed value versus threshold.
- **Lower panels** show traffic trends, security activity, top routes, and geography. Put traffic and security in aligned charts using the same time axis and distinct y-axes in separate panels.

## 4. Globe and geographic analysis

### Visual encoding

Render a low-detail globe with subdued country boundaries, sparse graticules, and a dark ocean surface. Represent country or regional totals through proportional discs at public geographic centroids. The legend states that points are regional aggregates. Disc **area** encodes count, using radius proportional to the square root of the value with documented minimum and maximum radii. Use one scale for the current dataset across pan and zoom. Show the exact count in tooltips, including when the display radius is capped. Keep the current selection visible with an outlined marker.

Modes are **Page views**, **Requests**, **Security detections**, and **Confirmed blocks**. Update the title, units, legend, ranking, and accessible summary together whenever the mode changes. Security markers show the aggregated location associated with the request source. Show no animated attack paths or inferred origin-to-target arcs. Region breakdown requires sufficient coverage and a configured small-count threshold. Show an Unknown location row and keep its count in the overall total. Present a separate Suppressed aggregate when small groups are hidden.

### Motion, controls, and selection

| Interaction | Required behavior |
| --- | --- |
| Initial render | Load KPI text and the geography table before the optional globe. Center on a default world view. Auto-rotate the desktop globe once every 90 seconds when visible and motion is permitted. |
| Pause and resume | Use a persistent labeled toggle. Pause while the operator inspects a marker, uses map controls, or has a region selected. Preserve a deliberate pause across refreshes. Start paused for reduced-motion users and on touch devices. |
| Drag and zoom | Drag rotates. Provide keyboard-operable rotate and zoom controls, a reset button, and touch pinch when the map is engaged. Page scroll works outside the map. |
| Inspect | Pointer hover, focus through the linked ranking, or tap reveals country or region, count, share of selected total, and previous-period change when available. Tap or Enter selects and filters the dashboard. |
| Filter | A visible country or region chip shows the selection. Clearing it restores the prior world scope. Selecting through the table updates the globe and the selected row. |
| Refresh | Replace aggregates while preserving camera, zoom, and selection. A selected region with zero activity stays selected and displays zero. |
| Fallback | Provide the accessible geography table for unsupported rendering, low-power mode, load errors, and users who prefer it. The table preserves range, metric, counts, and filtering. |

The table includes rank, location, count, share, previous-period change, and a short trend when available. Sort by count descending and use the location ID as the stable tie-breaker. Bucket geography by country by default. For unresolved or proxy-obscured locations, use Unknown. Display geographic attribution as approximate and avoid exposing precise coordinates associated with visitors.

## 5. Traffic definitions and charts

| Metric | Definition | Data handling |
| --- | --- | --- |
| Page views | Count accepted storefront page-view events, including client-side route changes. | Deduplicate each event ID. Exclude admin, preview, health, assets, and synthetic probes. Document identified-bot filtering and its limitations. |
| Sessions | Count sessions started in the selected interval where authorized collection is enabled. | A new session begins after 30 minutes of inactivity. Use a first-party opaque identifier with restricted lifetime and scope. Show “Unavailable” when collection is disabled. |
| Requests | Count received HTTP requests in the configured collector scope, once per canonical request. | Document coverage by source. Keep request counts distinct from page views and deduplicate the same request seen at multiple layers. |
| Error rate | 5xx responses divided by requests with known HTTP status in the selected scope. | Show the denominator. A zero denominator yields “Unavailable”. Include 4xx in a distinct series. |
| Latency p95 | The 95th percentile of completed request durations at a named collector. | Calculate using raw durations within retention or mergeable histograms. Display sample count and collector layer. |
| Security detections | Count distinct recorded detection events after deduplication. | One request may contribute multiple detection events. Show affected request counts as a separate measure where correlation is available. |
| Confirmed blocks | Count distinct requests blocked according to a trusted enforcement source. | Unknown outcomes or responses without enforcement evidence stay outside this total. |

All time windows use inclusive start and exclusive end. Store timestamps in UTC and display dates and bucket labels in the chosen timezone. Show UTC offset for ambiguous local times. Compare a range with an immediately preceding interval of equal elapsed duration. If the previous value is zero, show absolute change or “New activity”. Show data coverage beneath comparisons when it affects interpretation.

| Visualization | Specification |
| --- | --- |
| Traffic timeline | Use a line with point labels on focus. Start with one-minute buckets for Live, five-minute buckets for 1 hour, hourly buckets for 24 hours, and daily buckets for longer ranges. Align previous period by elapsed offset with a dashed line. Display exact time and counts in the tooltip. |
| Volume and quality | Show separate aligned panels for request volume, error rate, and p95. Selecting an interval filters routes and geography. Show a gap for missing buckets and distinguish provisional current data. |
| Geography comparison | Use ranked horizontal bars with inline values, selected-location highlight, and an Other group where applicable. Geographic subtotals plus unknown and suppression groups reconcile to the total for the same scope. |
| Top routes | Show normalized route template, requests, response classes, p95, and rate change. Group unmatched paths without displaying raw URLs. Support sorting and drill-down using the route template. |
| Referrers and clients | Group by sanitized referrer domain or Direct/Unknown and coarse device family when available. Omit query strings and high-cardinality raw client details. |

Every chart has a descriptive title, unit, visible legend when applicable, keyboard access to values or a linked data table, and a plain-language summary. Classify a completed bucket with no observed events as zero. Classify a bucket affected by lost or unavailable collection as missing. A chart line must visually break across missing buckets.

## 6. Defensive security analytics

Organize the security page around **what was detected**, **what the system recorded as the outcome**, and **what the operator can verify**. Keep telemetry from collectors such as application rate limiting, authentication summaries, and administrator-configured edge security separate by source, then merge only where stable identifiers prove correlation.

| Signal | What to chart | Evidence in the drill-down |
| --- | --- | --- |
| Unusual authentication failures | Failure count, attempted-authentication denominator, failure rate, and trend | Auth route group, time window, signal source, rate-limited count, and distinct source estimate where safe |
| Request floods or rate limiting | Requests per minute, confirmed rate-limit decisions, 5xx rate, and p95 | Affected route groups, relevant collector, baseline and observed volume, and enforcement disposition |
| Edge or WAF detections | Events by configured rule family and disposition | Provider rule ID, sanitized category, first and last seen, coarse geography, outcome and source health |
| Application access denials | Recorded 401/403 activity by protected route group where collected | Access-control reason category and response class. Keep auth failures, policy denials, and verified edge blocks distinguishable. |
| Admin security activity | Sign-ins and recorded privileged changes where audit data is available | Authorized actor reference, timestamp, action category, affected object and correlation ID when available |

Use a stacked column chart for discrete detection categories if the series sum to distinct events. Keep blocked, challenged, allowed, and unknown dispositions as filters and labeled categories. Add a ranked table of affected route groups and a geography view by detections or confirmed blocks. Avoid labeling inferred anomalies as successful intrusions. A suspected issue needs a label that reflects the source and confidence.

### Event list and detail

List Time, Category, Severity, Outcome, Route group, Approximate region, Source, and Event ID. Support time range, category, outcome, region, and route filters plus stable cursor pagination. Sort newest first with event ID as tie-breaker. Detail adds first and last seen, event provenance, rule name and version, request or trace correlation ID where permitted, and an alert link. Escape all source-supplied strings. Use redacted structured fields. Omit raw request bodies, payloads, cookies, authorization headers, credentials, and raw IP addresses from the UI and analytics storage.

## 7. Alert rules and lifecycle

### Rule evaluation

Evaluate rules server-side on completed intervals. Treat the following values as pilot defaults for synthetic testing. An operator reviews thresholds against the store's normal traffic before enabling notification delivery. Show the current value, threshold, baseline value, window, evaluation timestamp, and data coverage in every alert.

| Rule | Proposed initial trigger | Recovery |
| --- | --- | --- |
| Traffic spike | Requests in a completed 5-minute window reach at least 300 and 3× the median of the previous 12 complete five-minute buckets for two consecutive evaluations. Require at least nine eligible baseline buckets. | Three consecutive eligible windows below the trigger. |
| Traffic spike with service degradation | Traffic spike is active and the 5xx rate is at least 5% with at least 100 classified requests for two consecutive complete 5-minute windows. | Three eligible windows below the degradation trigger. The traffic alert remains open if its own condition persists. |
| Authentication failure surge | At least 30 failures and at least 50% of recorded authentication attempts fail in a complete 5-minute window for two evaluations. | Three eligible windows below the trigger. |
| Verified edge blocking surge | At least 60 unique confirmed blocks in a complete 5-minute window for two evaluations, scoped to a configured trusted enforcement source. | Three eligible windows below the trigger. |
| Collector stale | No heartbeat or completed bucket within twice the configured heartbeat interval, with a minimum grace period of 2 minutes. | Two healthy heartbeat checks and evidence that completed buckets have resumed. |

For a zero baseline, apply an explicitly configured absolute threshold and display “Absolute threshold”. For an insufficient baseline, display “Learning baseline”, continue collecting, and keep independent absolute rules eligible if configured. A delayed or incomplete interval cannot open or clear a threshold alert. Mark the existing alert as evaluation delayed and link the collector incident. Persist rule version and thresholds used so historical alerts remain explainable.

### Workflow and delivery

1. **Open.** Create one active item per store, rule, and configured grouping key. Record start, evaluation window, severity, and references to evidence. Repeat matches update last seen and peak value.
2. **Acknowledge.** Record operator and timestamp. Keep monitoring and show ownership separately from condition state.
3. **Escalate.** Upgrade severity when the configured escalation trigger holds. Link related alerts, such as an overlapping spike and degradation. Deliver a single escalation notification per severity transition.
4. **Recover.** Close the signal automatically after its recovery rule passes. Record resolved time and retain the evidence. A recurrence after resolution creates a new incident linked to the previous one.
5. **Notify.** Provide in-app alerts first. Optional outbound delivery requires configured recipients and authorization. Send store name, rule, severity, timestamps, counts, and an authenticated link. Delivery failures have retry status and do not change the incident state. Deduplicate notifications by incident, state transition, and destination.

Alert detail includes a chart with onset and recovery markers, threshold line, linked same-window Traffic and Security views, contributing factors, activity log, and operator notes. The alert drawer focuses its title on open and returns focus on close. Live updates summarize new alerts in a polite announcement without interrupting keyboard navigation.

## 8. Telemetry and engineering handoff

| Contract | Proposed fields and behavior |
| --- | --- |
| Collection event | Store ID from server context, unique collector event ID, observed and received UTC timestamps, event category, collector ID, normalized route group, optional method and response class, duration, coarse geography, and correlation ID where available |
| Security extension | Trusted source, rule family and rule ID, sanitized signal reason, confidence, disposition, and policy version |
| Read model | Scope, UTC range, timezone, bucket size, coverage by collector, watermark, generated timestamp, series and totals, geographic buckets, and comparison metadata |
| Alert record | Incident ID, rule ID and version, grouping key, condition and acknowledgement state, severity, open/last observed/resolved timestamps, evaluation evidence, assigned operator when supported, and delivery status |

- Collect storefront page views with a scoped first-party interface when enabled. Use a separate trusted application or edge channel for request and security signals. Validate event types and sizes. Reject client-supplied claims about security outcomes, roles, or store ownership. Apply bounded queues and publish dropped-event counts and collector delay.
- Resolve coarse location at a verified edge or within an authorized server process. Accept forwarded metadata only from configured trusted infrastructure. Use an unknown bucket for unverifiable metadata. Document proxy and VPN effects in the UI help. Retain derived geography and prevent analytics logging of raw location inputs.
- Aggregate on the server. For the first self-hosted release, evaluate bounded SQLite aggregation with indexed time, category, route group, and country keys. Keep writes and retention work from delaying storefront checkout. Verify write contention and reporting performance before selecting retention defaults.
- Provide protected, read-only summary, series, geography, event-list, and alert-detail interfaces. Require explicit permissions for acknowledgment and rule or recipient edits. Enforce authorization on every endpoint and store scope server-side. Reuse the current administrator guard for the first release. Add delegated roles only when the permission model exists and is verified.
- Validate range, dimensions, and timezone centrally. Bound result sizes and cache only within the authenticated store and scope. Provide stable cursors for detailed rows. Use atomic updates or equivalent consistency for alert transitions so concurrent acknowledgments and retries produce one durable result.
- Audit rule edits, recipient changes, acknowledgments, and privileged access to event detail where configured. Record actor, timestamp, action, and redacted change context. Use explicitly scoped retention for event detail, aggregates, and alert history. Expose the limits in settings and enforce scheduled deletion.
- Make setup show collector connectivity, permission state, last heartbeat, last event, time lag, geo coverage, and rule evaluation status. Use distinct labels for live production observation and sample data. No production notification can originate from sample data.

## 9. State, accessibility, and performance requirements

| State | Interface behavior |
| --- | --- |
| Initial loading | Render the page title and controls immediately. Preserve panel dimensions with local placeholders. Load the geography table and KPIs independently of the globe. |
| Empty, healthy source | Show zero and the selected range. Offer a broader range or a collector status link where appropriate. |
| Unconfigured or unavailable | Explain which collector is required and link authorized operators to Settings. Distinguish a disabled metric from an active metric with zero results. |
| Partial or delayed | Display the last complete bucket, affected sources, and provisional values. Keep valid unaffected panels usable. |
| Request failure | Keep any last successful snapshot visibly timestamped and offer retry. Disable stale comparisons where their inputs are unavailable. |
| Unauthorized | Show an access-denied page or sign-in prompt as appropriate. Clear previously loaded sensitive data when access changes. |

- Meet a proposed WCAG AA design target. Verify contrast, visible focus, accessible names, keyboard-only navigation, reduced motion, operation without drag, zoom to 200%, and reflow at 320 CSS px. Use touch targets of at least 44 × 44 CSS px for primary mobile controls.
- Lazy-load globe assets after core widgets. Suspend drawing while the panel is hidden. Cap visual point density through clustering and provide a lower-detail mode. Keep geography tables and alert actions usable while 3D rendering is active.
- Proposed performance budgets are p95 under 1 second for a cached 24-hour dashboard read, first usable KPI and alert controls within 2.5 seconds on the agreed reference device and connection, and at least 30 frames per second during globe rotation on the reference desktop. Record hardware, dataset size, collector setup, and measurement method. Set app-specific limits after profiling the storefront and the admin route together.

## 10. Build sequence and acceptance evidence

| Milestone | Delivery | Evidence required |
| --- | --- | --- |
| Design prototype | Overview and globe, traffic, security, alert detail, settings, and state variants. Use a deterministic fixture with ordinary traffic, spikes, blocks, unknown geography, and outages. | Desktop, tablet, and phone screenshots. A recording shows rotation, country drill-down, a spike investigation, and reduced-motion or table mode. |
| Traffic pilot | Production request aggregation, authorized page-view collection, globe, region drill-down, charts, source health, and defensive data handling. | Fixture counts reconcile across timeline, overview, and geography. Record duplicate events, zero versus missing buckets, timezone changes, and relaunch persistence. |
| Security and alert pilot | Trusted signals, event drill-down, in-app rules, acknowledgement and recovery. | Replay sanitized synthetic fixtures for authentication failures, confirmed blocks, high traffic, degradation, and loss of telemetry. Verify thresholds, deduplication, actor history, and access controls. |
| Operational rollout | Retention, performance tuning, optional authorized outbound delivery, operator guidance and error recovery. | Profile production-like traffic and checkout simultaneously. Verify collector recovery, retention deletion, notification retries and duplicate prevention. |

### Acceptance scenarios

1. Navigate by keyboard from the globe mode selector to the location table, select a country, and confirm that all scoped components and the URL reflect it. Reload and use Back to verify state restoration.
2. Verify that page views and requests produce different counts for a fixture containing repeated page-view event IDs, asset traffic, and correlated edge and origin events.
3. Ask the fixture to supply 1,000 requests distributed across known, unknown, and suppressed geographic groups. All displayed geographic counts must reconcile to the scoped total when read at the same watermark.
4. Replay a healthy volume surge and confirm that it creates a traffic spike with no service degradation alert. Add qualifying 5xx activity to activate the related degradation rule. Confirm each condition resolves independently.
5. Replay detections with allowed, blocked, and unknown outcomes. Confirm the confirmed-block KPI increments only for uniquely verified enforcement and the event detail identifies the source of evidence.
6. Interrupt a collector during a spike. Confirm delayed coverage, a timeline gap, preservation of the prior alert's state, and recovery behavior after eligible data resumes.
7. Verify unauthorized admin sessions receive the intended 401 or 403 responses. Verify a customer cannot retrieve observability data through a direct route, and access revocation clears the current operator view.
8. Review screens, logs, and notification payloads for raw IPs, secrets, and private request contents. Confirm all sample dashboards and simulations are labeled.
9. Exercise the experience with reduced motion, keyboard only, mobile touch, and disabled hardware acceleration. Confirm analytical values and alert actions remain available.
10. Validate performance under the agreed reference traffic and device profile, then attach API timings, browser traces or equivalent measurements, screenshots, and test results to the candidate revision.

### Decisions for pilot approval

- Confirm traffic collection coverage by hosting environment, whether session measurement is enabled, and the geographic resolution and suppression threshold.
- Identify the supported trusted edge source for the first integration and assign owners for collector configuration and incident triage.
- Approve retention, alert severity mapping, notification destinations, and a threshold calibration period using representative store traffic.
- Confirm pilot dataset size, supported browsers, and the reference desktop and mobile devices for design acceptance.
