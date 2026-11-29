# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Primary audience: technical recruiters, engineering teams, potential collaborators, and professional peers evaluating Michael Aristyo Rahadiyan for software engineering, applied AI, and system reliability roles or collaborations.

## Product Purpose

Provide a fast, scannable, and verifiable engineering portfolio that introduces Michael Aristyo Rahadiyan's identity, professional experience, selected software projects, research/innovation work, and verified academic/training credentials—supporting a 30–60 second overview on the homepage and deeper technical reading in dedicated case studies.

## Positioning

A personal engineering portfolio built on factual integrity and evidence-first storytelling across three complementary disciplines: Software Engineering, Applied AI, and System Reliability—combining enterprise application support experience (BNI), technical instruction (LePKom), and local-first AI / desktop / automation engineering projects without inflated metrics or unverified claims.

## Operating Context

- Delivered as a static-first Astro site backed by build-time Supabase PostgreSQL/Storage content (with explicit fixture fallback only for local development/testing, never silent fallback in production builds).
- Core navigation, case studies, credentials, and contact links must work without visitor authentication, client-side database queries, or JavaScript dependency for essential reading.
- Companion domain specifications in the repository (`content.md`, `sitemap.md`, `architecture.md`, `design.md`) govern editorial facts, routes, technical architecture, and visual identity respectively.

## Capabilities and Constraints

- **Language:** English-only baseline (Indonesian localization deferred).
- **Routes:** `/` (editorial homepage), `/projects` (curated archive), `/projects/[slug]` (engineering case studies), `/innovation` (research & innovation), `/credentials` (certificates & training), and `/404` (real HTTP 404). `/notes` remains deferred until authored articles exist.
- **Publication & factual gates:**
  - Never expose job availability, KPPS experience, private phone numbers, internal banking telemetry, or unverified social links.
  - Keep BNI SRE work clearly framed as a simulated Proof of Concept (never a production BNI deployment) and keep `/projects/ai-agentic-sre` gated until approved.
  - Keep CONNEXTS AI – Network Guard attributed as a team project (owner role: Backend Engineer), with team-reported metrics contextualized and `/innovation/connexts-ai-network-guard` gated until evidence is approved.
  - Keep LePKom roles separated cleanly and preserve undated supplementary freelance experience.
- **Undecided / pending launch items:**
  - Public-safe PDF CV (pending owner-approved sanitized PDF with phone/availability removed before enabling `Download CV`).
  - Hugging Face profile URL verification.
  - Custom domain, hosting provider selection, and remote deployment (held behind explicit owner approval).

## Brand Commitments

- **Owner / Identity:** Michael Aristyo Rahadiyan (`Michael-dvs` wordmark).
- **Exact Professional Headline:** `Software Engineering | Applied AI | System Reliability`.
- **Authentic Portrait:** Original portrait cutout (`src/assets/portrait-michael.png`); never replace with AI-generated imagery or alter appearance.
- **Editorial Voice:** Direct, understated, first-person for personal narrative and contribution; neutral descriptive language for product summaries. No marketing superlatives, fake testimonials, or unsubstantiated benchmarks.

## Evidence on Hand

- **Portrait & Experience Media:** `src/assets/portrait-michael.png`, `src/assets/experience/lepkom-lab-session.jpg`, `src/assets/experience/lepkom-mentoring.jpg`.
- **Brand Marks:** `src/assets/brands/bni-logo.svg`, `src/assets/brands/gunadarma-emblem.png`, `src/assets/brands/ibm-logo.svg`.
- **Project Screenshots:** Windexer (`src/assets/projects/windexer-*.png`), Music-Wails (`src/assets/projects/music-wails-ui.png`), FinExtract (`src/assets/projects/finextract-ui.png`), plus Botseri case study documentation.
- **Credentials:** 6 Universitas Gunadarma academic/intensive certificates and 2 IBM training certificates (pathway excluded from count).
- **Explicitly Absent (do not fabricate):** Public-safe PDF CV, independent third-party benchmark validation for CONNEXTS AI, live production banking screenshots.

## Product Principles

1. **Truth over decoration:** Publish only verified facts, authentic project screenshots, and clearly attributed individual vs. team contributions.
2. **Progressive disclosure:** Keep the homepage scannable in under a minute; place deep architecture, trade-offs, and limitations in dedicated case studies.
3. **Static-first reliability:** Core content and navigation remain fast and accessible without runtime database calls, auth walls, or heavy client JS.
4. **Strict publication boundaries:** Enforce schema and build-time gates so drafts, internal keys, and unapproved assets never reach public HTML or bundles.

## Accessibility & Inclusion

- Target **WCAG 2.2 AA** compliance across all published routes (`320px–1920px` viewports, `200%` text zoom, keyboard navigation, visible focus, semantic landmarks).
- Honor `prefers-reduced-motion: reduce` and `prefers-reduced-transparency: reduce` with clean static/solid fallbacks.
