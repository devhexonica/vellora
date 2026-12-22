VELLORA PRESCHOOL WEBSITE + STAFF PORTAL
========================================

CONTENTS
--------
- The preschool website is served at /
- The staff portal is served at /staff/
- The server uses Node.js built-in modules plus Sharp for local poster rendering.

DEPLOY TO A NODE HOST
---------------------
1. Deploy the project root containing index.html, server.js, package.json, the assets folder, the marketing agent files, and Vellora-Deployment/staff.
2. Select Node.js 20.9 or newer and install dependencies with "npm install".
3. Use "npm start" as the start command (or "node server.js").
4. Configure the host to listen on its assigned PORT environment variable.
5. Connect your domain and enable HTTPS.
6. Test the home page and the /staff/ path.

The project root is the document root. Keep the "assets" folder and
"Vellora-Deployment/staff" folder in their project locations alongside
index.html, server.js and package.json.

STATIC HOSTING
--------------
You may upload the extracted folder to a static host that serves index.html,
preserves the /staff/ directory, and supports HTTPS. Set the site root to the
folder containing index.html. The included Node server is not used in that case.
The Marketing Agent and its scheduled publishing require the Node server and
cannot run on static hosting alone.

IMPORTANT STAFF PORTAL SECURITY NOTICE
--------------------------------------
The staff portal included here is a client-side prototype. Its administrator
login is hard-coded in the browser app, and staff data is stored in each
browser's localStorage. Users can inspect or modify browser code and storage.
This does NOT provide real authentication, central data storage, or protection
for confidential staff/payroll data.

Do not use the bundled staff portal with real confidential records or expose it
as a production staff system. Before doing so, replace its authentication and
localStorage data model with a server-backed application, enforce authorization
on every API request, and keep secrets only on the server. HTTPS alone does not
fix the client-side authentication limitation.

STAFF LOGIN ACCOUNTS (vellora_db)
---------------------------------
The Admin tab of the staff portal signs in against the users table in
vellora_db, and only accounts with the admin or superadmin role are accepted.
Seeded accounts start with no password and cannot log in. Set one per account
from the project root, with DB_* values in .env:
  npm run set-password -- admin@vellorapreschool.in
  npm run set-password -- admin@vellorapreschool.in --generate
Passwords must be at least 12 characters. Setting a password signs that user
out everywhere. After 10 failed logins from one address, logins from it are
refused for 15 minutes.

Teachers and other staff do not sign in on the website. Their logins for the
Vellora mobile app (mobile number + password) are created from the Staff
Management tab; see DEPLOY.md, "Staff, teachers and the mobile app".

The original marketing studio creates local drafts. The separate Marketing Agent
can publish scheduled Instagram posts after its server and Meta account are
configured. Google Business Profile publishing and review replies are not yet
enabled and require Google API access approval.

The elephant chat assistant answers a small set of school FAQs from information
included in the website. It does not use a remote AI model, and specific seat
availability, fees, or unlisted questions should be confirmed with the school.

The class PDF downloads are original Vellora family learning overviews marked
for school review. They are not official Kreedo syllabi or Kreedo publications.

PRESCHOOL WEBSITE CONTENT
-------------------------
Review all phone numbers, admissions details, photos, legal notices, and school
claims before publishing. Obtain consent before using identifiable children's
photos. The included gallery images are illustrative.

The website includes parent FAQs and an admissions getting-started guide. Confirm
program age eligibility, fees, availability, and registration/document requirements
with the school before publishing changes to those details. The guide is an overview,
not a guarantee of placement or timing. Current school-provided information lists
preschool hours as 9:00 AM–2:30 PM, daycare hours as 9:00 AM–6:00 PM, and transport
coverage in Handewadi Road, MahadevWadi Road, Kalepadal and Undri. Current program
age ranges are confirmed by the school; there is no separate admission age cutoff.

MARKETING AGENT
---------------
The Marketing Agent is available at /marketing-agent/ when running server.js.
It can create branded 1080x1350 campaign posters from school-approved imagery
and reviewed copy, and publish one Instagram post per day at the configured
India time. This first rollout uses a branded template rather than AI-generated
artwork. The Google Business Profile connector is gated until Google API access
is available. The selected review policy is to thank every review.
It uses the staff portal's sign-in: website administrators signed in to the
portal can open it; anyone else is sent to the portal's login page.

Before exposing the server to the internet, configure these as host environment
variables (never commit actual values):
- MARKETING_TOKEN_ENCRYPTION_KEY: base64 for 32 random bytes
- MARKETING_PUBLIC_URL: the public HTTPS origin of this server
- META_APP_ID and META_APP_SECRET: credentials for your Meta developer app
- META_GRAPH_API_VERSION: the Graph API version enabled for that app
- META_REDIRECT_URI: https://your-domain/marketing-api/oauth/instagram/callback

The Instagram account must be a professional Business or Creator account linked
to the Facebook Page authorized in the Meta flow. Connect it from the Marketing
Agent console after deployment.

Run exactly one server instance so scheduled jobs cannot duplicate. Keep the
service and its marketing-data directory on persistent storage, use an HTTPS
reverse proxy, and restrict file access to the server operator. Daily
auto-publishing remains disabled until configuration and account authorization
are complete. A local ComfyUI installation alone is not reachable by the hosted
agent; template artwork is used until a hosted image model is configured.

For local configuration, copy .env.example to .env and fill in the values. A
token encryption key can be generated with:
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
Do not use the example domain or leave the admin username/password empty.
