# Dynamic Icon & Institution Logo Management (CMS Asset Registry)

## Overview

The private portfolio CMS (`/admin/media`) integrates a **Dynamic Asset Registry** directly into the Media Library so the owner can upload, preview, reuse, replace, archive, and publish custom technology icons, functional icons, and institution/company/issuer logos without modifying application source code or adding hardcoded TypeScript enumerations.

All **27 built-in verified skill icons** (`TechIcon.astro`) and **3 built-in institution logos** (`BNI`, `Universitas Gunadarma / LePKom`, `IBM` in `BrandLogo.astro`) remain preserved and selectable alongside custom uploaded assets.

## Asset Reference Model

Content records store stable, backward-compatible asset references:

- **Built-in tech/functional icons:** `'go'`, `'python'`, …, `'workflow-integration'` (27 verified keys)
- **Built-in institution logos:** `'bni'`, `'gunadarma'`, `'ibm'`
- **Custom uploaded assets:** `'asset:<SOURCE_KEY>'` (e.g., `asset:A-KUBERNETES-4F2A`), validated by `/^asset:[A-Z0-9_-]{2,80}$/`
- **Explicit removal:** `'none'` (renders no icon/logo rather than guessing from organization/skill name)
- **Auto-match (skills only):** omitted / empty string

Custom icons and logos are stored in `public.portfolio_assets` using additive metadata (`display_name`, `attribution_url`) and expanded `category` (`icons`, `logos`) and `kind` (`tech_icon`, `functional_icon`, `institution_logo`, `company_logo`, `issuer_logo`, `brand_asset`) values.

## Supported Formats & Security Controls

1. **Raster formats (`image/png`, `image/webp`, `image/avif`, `image/jpeg`):**
   - Verified via binary magic bytes (never trusting file extension or `Content-Type`).
   - Re-encoded via `sharp` to strip EXIF/GPS metadata and verify dimensions (`<= 12000px`).
2. **Vector format (`image/svg+xml`) — Icon & Logo categories only:**
   - Strictly limited to `512 KB` (`SVG_MAX_BYTES`) and permitted only for icon/logo categories and kinds (`icons`, `logos`, `tech_icon`, `functional_icon`, `institution_logo`, `company_logo`, `issuer_logo`, `brand_asset`).
   - Server-side `validateAndSanitizeSvg` rejects `<script>`, `<foreignObject>`, `<iframe>`, `<object>`, `<embed>`, `<animate*>`, `<!DOCTYPE>`, `<!ENTITY>` (XXE), inline `on*=` event handlers, `javascript:` / `vbscript:` / `data:` URIs, CSS `@import` / `expression()`, and external `href` / `url()` references.
   - Uploaded SVGs are **never injected inline into HTML**; they are delivered solely via `<img src="...">` with optical sizing (`object-fit: contain`), isolating them from page DOM and script execution.
3. **Access Control:**
   - All uploads, metadata edits, replacements, promotions, and deletions require an authenticated administrator session (`portfolio_is_admin()`) with CSRF origin validation and Supabase RLS / Storage policies.

## Reuse, Replacement & Deletion Protection

- **Reuse across modules:** The same custom logo (`asset:<SOURCE_KEY>` or linked `institution_logo` / `issuer_logo`) can be selected in Experience, Education, Training Pathway, Credentials, and Research & Awards via the reusable visual **Asset Picker** (`AssetPickerModal.astro`).
- **Safe replacement:** Replacing an asset file in `/admin/media` preserves its stable `id` and `source_key`, writes a new content-hashed Storage path, and updates `public_object_path` if already public—preventing broken image URLs across all referencing records.
- **Usage-checked deletion (`409 ASSET_IN_USE`):** `listMediaAssets` and `archiveOrDeleteMediaAsset` inspect both `portfolio_asset_links` and dynamic `asset:<SOURCE_KEY>` references across published tables and pending `portfolio_drafts`. Referenced assets cannot be archived or deleted until unlinked.

## Draft, Private Preview & Publication Lifecycle

1. **Private by default:** Every uploaded icon or logo starts in `portfolio-private` (`storage_visibility = 'private'`, `approval_state = 'pending'`, `editorial_state = 'draft'`).
2. **Immediate private preview:** `/admin/preview` resolves private registry assets via short-lived signed URLs so the owner can inspect custom icons and logos before publishing.
3. **Controlled publication:** Publishing from `/admin/publishing` promotes private registry assets (`tech_icon`, `functional_icon`, `institution_logo`, `company_logo`, `issuer_logo`, `brand_asset`) that are actively referenced by published content into `portfolio-public` with immutable cache headers (`Cache-Control: 31536000`). Unreferenced private files and unapproved private documents remain strictly private.
4. **Safe public fallback:** If a referenced custom asset is unavailable or private during a public build, public components omit the broken `<img>` cleanly (or fall back safely) without disrupting layout.

## Database Migrations

- `supabase/migrations/202611290004_backfill_experience_institution_logos.sql`: Backfills existing `EXP-BNI` (`bni`) and `EXP-INSTRUCTOR` / `EXP-LAB` (`gunadarma`) rows.
- `supabase/migrations/202611290005_dynamic_asset_registry_and_svg_support.sql`: Adds `display_name` and `attribution_url` to `portfolio_assets`, expands category/kind/entity_type/purpose CHECK constraints, and enables `image/svg+xml` in `portfolio-private` and `portfolio-public` buckets.
