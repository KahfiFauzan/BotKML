# Infranexia KML Incident Assistant

**Internship mapping prototype (2025) — not a production service.**

This is the updated *project/display name* for the existing BotKML repository. The repository URL stays unchanged so existing links continue to work.

## What is implemented in source

- Telegram long-polling bot with NIK allowlist registration, per-user in-memory sessions, and SQLite project/location storage.
- User-submitted asset locations for ODC, ODP, poles, handholes; selectable equipment and pricing items.
- Cable-route waypoint entry and total **straight-line Haversine segment distance** as an estimate, not surveyed actual cable length.
- Geoapify static PNG with OSM-bright map style; KML placemarks for assets and CSV RAB reports.
- Optional Gmail/Nodemailer reports, with Telegram file fallback.

## Not implemented / not verified

- Automatic discovery of the closest ODP/ODC from a real network inventory.
- Outage auto-detection, network topology lookup, road-matched routes or accurate physical cable distance.
- Full OpenStreetMap integration: the code uses Geoapify static maps with an OSM style.
- KML cable LineStrings (the generated KML currently lists assets only).
- Production deployment, real-user validation, or an automated integration test suite.

## Code review findings

- Previously, report generation referenced an undefined `from` variable; changed to sender metadata stored in the session.
- SQLite item insertion must receive the point_id separately; corrected relevant calls to preserve asset links.
- `generateReports.js` used `logError` without importing it; fixed.
- Registration and sessions are not persistent across restarts.
- Project names should be sanitized before being used as file paths; do not use untrusted data in production.
- Older repository history includes bundled dependencies, a local SQLite database and logs; these are not appropriate for a public production repository. Audit history and remove or rotate any sensitive operational data or credentials before real deployment.

## Portfolio preview

Browser-based educational preview, using synthetic asset names, coordinates and distances. It does not connect to company data, Telegram, or a live network.

https://kahfifauzan.github.io/#work

## Run locally with test data

Run npm install, then npm run check. Configure a private .env with TELEGRAM_TOKEN, GEOAPIFY_API_KEY, ALLOWED_NIKS and optional EMAIL_USER, EMAIL_PASS and EMAIL_TO. Launch with node index.js. Never commit .env or real NIK/customer/network coordinates.

Technology: Node.js, Telegram Bot API, SQLite, Geoapify / OpenStreetMap styled base map, Haversine distance, KML, CSV and Nodemailer.