# Lerone Group – Website Development V4
## Developer handover for James Orillaneda

This package exports the actual saved V4 preview files, including the Our People & Expertise enhancement, from the deployment archive of 22 December 2026. No website pages or assets have been recreated for this handover.

Reference preview: https://lerone-possibilities-v4.safeavocet32.chatgpt.site

## Run locally
Extract this ZIP. From the extracted folder run:

    python -m http.server 8080 --directory dist

Then open http://localhost:8080/. No package installation or compilation is required for this static preview. Keep the folder layout and asset paths intact.

## Structure
- dist/index.html: homepage, land transformation, masterplan and concept-to-construction
- dist/properties.html and property.html: marketplace and individual listing views
- dist/list-property.html: owner submission
- dist/dashboard.html: prototype property management dashboard
- dist/case-study.html: project storytelling
- dist/team.html: Our People & Expertise
- dist/*.css and dist/*.js: styling and interaction code, including illustrative listing data
- dist/assets/: logo, hero artwork and design reference image
- SOURCE_MANIFEST.sha256: checksums of the unmodified exported website files

The hosting-specific .openai configuration is intentionally omitted. The ZIP is standalone and contains the static site source, rather than a Git history or server/database export.

## GitHub and deployment
1. Kareem should create a private GitHub repository under a Lerone-controlled account; invite James as collaborator.
2. Extract and commit the ZIP contents, so dist/ and README.md are at the repository root.
3. Use a separate development branch and staging deployment. For a static hosting provider, publish the dist/ folder.
4. Compare all pages and interactions against the reference preview on desktop and mobile.
5. Obtain Kareem's approval before connecting the production domain or changing the existing live website. Leave V2, V3 and V4 previews intact.

## Production readiness
- The property records and speculative land/home concepts are illustrative and require approval.
- The map/masterplan is a demonstration, not authoritative survey/GIS data.
- Confirm team names, credentials, photography, employee/partner classification and corporate details.
- The dashboard prototype uses browser-local data; implement authenticated, authorized server-side CRUD and persistent storage before real client use.
- Audit inquiry links and establish approved contact details, secure submission endpoints, privacy/consent, spam protection and lead routing. Demo interactions are not a functioning backend or CRM.
- Verify licensing of assets, accessibility, mobile responsiveness, SEO, speed, analytics consent, backups and monitoring.
- Do not store passwords, API keys or customer information in a Git repository. Set environment variables on the hosting provider where needed.

## Acceptance checks
All navigation and relative assets load, marketplace filtering and listing details work, land transformation and masterplan interactions work, configurator and team stage interactions are usable on mobile, and production inquiry and administration functions are tested with authorized accounts prior to launch.
