# Deploying Vellora to the live server

The live site (www.vellorapreschool.com) runs `server.js` with Node behind nginx
on an Ubuntu server, with MySQL `vellora_db`. Run these steps on that server.

## 1. Find the app

```bash
pm2 ls                                    # if it runs under pm2: note the app name
systemctl list-units --type=service | grep -iE 'vellora|node'   # if it runs under systemd
grep -R "proxy_pass" /etc/nginx/sites-enabled/   # which port nginx forwards to
```

Go to the app folder (`pm2 describe <name>` shows it as "exec cwd"), then:

```bash
git status            # must be a clone of github.com/devhexonica/vellora, branch main
git log --oneline -1
```

If `git status` shows local changes, review them before pulling. If the folder
is not a git clone, clone the repo into a new folder and copy the existing
`.env` and `marketing-data/` into it.

## 2. Back up the database

```bash
mysqldump -u root -p vellora_db > ~/vellora_db_$(date +%F_%H%M).sql
```

## 3. Check the sessions table exists

```bash
mysql -u root -p vellora_db -e "SHOW TABLES LIKE 'sessions';"
```

If nothing is listed, create it:

```sql
CREATE TABLE sessions (
    id          CHAR(36) PRIMARY KEY DEFAULT (UUID()),
    user_id     CHAR(36) NOT NULL,
    token_hash  VARCHAR(255) NOT NULL UNIQUE,
    expires_at  DATETIME NOT NULL,
    created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_session_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;
```

The database user in `.env` needs SELECT, INSERT, UPDATE and DELETE on
`vellora_db` (including `sessions`).

## 4. Update the code

```bash
git pull origin main
npm ci --omit=dev
```

## 5. Update `.env`

Add (or set) these two lines:

```
NODE_ENV=production
TRUST_PROXY=1
```

Do not add `DB_SERVER_PUBLIC_KEY_FILE` unless the database connection fails
with a "caching_sha2_password ... public key" error after restarting; if it
does, set it to the server's `public_key.pem` in the MySQL data directory
(often `/var/lib/mysql/public_key.pem`).

Check the nginx `location` block for the site forwards the client address:

```nginx
proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
proxy_set_header X-Forwarded-Proto $scheme;
```

If you add them: `sudo nginx -t && sudo systemctl reload nginx`.

## 6. Restart

```bash
pm2 restart <name>            # or: sudo systemctl restart <service>
pm2 logs <name> --lines 20    # should end with "Vellora Preschool website is running"
```

## 7. Set the admin password

```bash
npm run set-password -- <admin email>
```

Use the admin email that exists in the live `users` table. Passwords must be
at least 12 characters. Accounts whose password was stored by the older
SHA-256 login keep working and are upgraded to the new hash on their next login.

## 8. Check

```bash
curl -s -o /dev/null -w "%{http_code}\n" https://www.vellorapreschool.com/api/staff        # 401
curl -s https://www.vellorapreschool.com/api/health/db                                     # {"connected":true,...}
```

Then open https://www.vellorapreschool.com/staff/, press Ctrl+F5, and sign in on
the Admin tab.

## Later updates

```bash
mysqldump vellora_db > ~/vellora_db_$(date +%F_%H%M).sql
git pull origin main && npm ci --omit=dev
for f in db/migrations/*.sql; do mysql vellora_db < "$f"; done
pm2 restart <name>
```

Database changes live in `db/migrations/`, numbered in the order to apply
them. Each one is safe to run again, so running all of them on every update
is fine. Run them before restarting: new server code may need the new tables.

## Staff, teachers and the mobile app

Only administrators sign in on the website. Teachers and other staff sign in
to the Vellora mobile app with their mobile number and a password.

Staff are managed in the portal's Staff Management tab and stored in
`portal_staff` (migration 002). Saving a staff member also creates their app
login from the record's mobile number:

- a staff member with an Assigned Class gets the teacher role and sees only
  that class's students, without fee details; one without a class gets the
  staff role;
- a new staff member gets a temporary password, shown on their card until the
  page is reloaded. The server stores only its hash. At first sign-in the app
  asks them to choose their own password;
- the card's refresh button issues a new temporary password and signs them out;
- a staff member without a valid, unique 10-digit mobile number is saved but
  gets no login, and the portal says why;
- removing a staff member, or setting their status to Inactive or Resigned,
  switches off their login.

The office can also set a temporary password from the server:

```bash
npm run set-password -- 98765xxxxx
```

App API (bearer token, 30-day sessions): `POST /api/mobile/login`
`{mobile, password}`, `GET /api/mobile/me`, `POST /api/mobile/change-password`
`{currentPassword, newPassword}`, `POST /api/mobile/logout`. Until the
temporary password is changed, every other API answers 403 with
`code: "PASSWORD_CHANGE_REQUIRED"`.

Students are stored in `portal_students` (migration 001). Class names must
match the portal exactly: `Playgroup`, `Nursery`, `Jr.KG`, `Sr.KG`.

Run only one copy of the server: the marketing agent's daily job must not run twice.

## School records, homework, marks and parents (migration 003)

The first update that includes migration 003 needs three one-time steps
before the restart, in addition to "Later updates" above (`npm ci` installs
the new PDF library, pdfkit):

1. **Upload folder for homework photos**, outside the git clone so a pull or
   re-clone never touches it. Make it writable by the user pm2 runs as
   (`pm2 info <name>` shows it), then add it to `.env`:

   ```bash
   sudo mkdir -p /var/lib/vellora/uploads
   sudo chown <pm2 user>: /var/lib/vellora/uploads
   echo 'UPLOADS_DIR=/var/lib/vellora/uploads' >> .env
   ```

   Back this folder up together with the database.

2. **Larger request size in nginx.** Homework posts carry up to 4 photos, and
   nginx refuses anything over 1 MB by default ("413 Request Entity Too
   Large"). In the site's `server` block:

   ```nginx
   client_max_body_size 64m;
   ```

   Then `sudo nginx -t && sudo systemctl reload nginx`.

3. **Run the migrations**, as in "Later updates".

What changes:

- Attendance, leave, holidays, fee receipts, expenses, rents and other
  accounts are saved on the server (`portal_records`) instead of in the
  office browser. The first time the admin opens the portal after the update,
  records that browser created are uploaded; the built-in demo records are not.
  Other browsers see changes within a minute or on switching back to the tab.
- "Reset" in the portal is switched off.
- Staff check in, see attendance, request and cancel leave, see holidays and
  download their offer letter and payslips (PDF) in the app. Leave requests
  appear in the portal for approval.
- Teachers post homework with photos for their class and enter marks
  (`Unit Test 1`, `Term 1`, `Unit Test 2`, `Term 2`; English, Maths, EVS, Oral).
  Photos are re-encoded on the server, which removes location data.
- **Parents:** a student card's "Parent app password" button creates (or
  resets) the parent's app login on the student's parent mobile number and
  shows a temporary password once. Give it to the parent; the app makes them
  change it. A parent sees every child with that mobile number: fee status
  (paid from the office's receipts), receipt and fee-statement PDFs, the
  progress card, and the class homework. A mobile number that already belongs
  to a staff member cannot be used for a parent login.

Check after the restart:

```bash
curl -s -o /dev/null -w "%{http_code}\n" https://www.vellorapreschool.com/api/records/attendance   # 401
curl -s -o /dev/null -w "%{http_code}\n" https://www.vellorapreschool.com/api/mobile/homework      # 401
```

App API added (all bearer token): `GET /api/mobile/staff/profile`,
`GET /api/mobile/attendance?month=YYYY-MM`, `POST /api/mobile/attendance/check-in`,
`GET|POST /api/mobile/leaves`, `POST /api/mobile/leaves/:id/cancel`,
`GET /api/mobile/holidays`, `GET /api/mobile/documents`,
`GET /api/mobile/documents/:id/pdf`, `GET|POST /api/mobile/homework`,
`GET /api/mobile/homework/files/:id`, `POST /api/mobile/homework/:id/delete`,
`GET|POST /api/mobile/marks`, `GET /api/mobile/children`,
`GET /api/mobile/children/:id`, `GET /api/mobile/children/:id/fee-statement/pdf`,
`GET /api/mobile/children/:id/receipts/:receiptId/pdf`. Portal (admin
cookie): `GET /api/records/:collection`, `POST /api/records/:collection/batch`,
`POST /api/parents/password`.

The app itself is in a separate project (`VelloraParents`); its README covers
building it.

## Both parents, date of birth and gender (migration 004)

Run the migrations as in "Later updates" before restarting. Students now keep
date of birth, gender and two parents (name, email, mobile). The Excel import
reads these columns, besides `Students name`, `Class`, `Age`,
`Parents mobile Number` and `Roll number`:

`Date of Birth`, `Gender`, `Parent 1 Name`, `Parent 1 Email`,
`Parent 2 Name`, `Parent 2 Email`, `Parent 2 Mobile`

Both mobile numbers can sign in to the app and see the child. The student
card's "Parent app password" button asks which parent when there are two. The
import no longer fills in `9800000000` when the mobile number is empty.

## Fee payment by UPI in the app

Set the school's UPI ID in `.env`, then `pm2 restart <name>`:

```
SCHOOL_UPI_ID=yourschool@okaxis
SCHOOL_UPI_NAME=Vellora Preschool
```

Parents then see "Pay" on each unpaid fee slot and "Pay all due". The app
opens Google Pay, PhonePe, Paytm or any UPI app with the UPI ID, amount and a
note ("Vellora <child> <slot>") filled in; the parent confirms with their UPI
PIN. The app cannot see whether the payment succeeded: check the bank or UPI
statement and record the payment in the portal as usual, and the receipt then
appears in the app. Use a business/merchant UPI ID (bank, PhonePe Business,
Paytm for Business, Google Pay for Business): UPI apps often block or limit
pre-filled payments to a personal UPI ID. With `SCHOOL_UPI_ID` empty there are
no Pay buttons.

## Principal, notifications and homework tracking (migration 005)

Run the migrations as in "Later updates" before restarting.

- **Principal.** A staff member whose designation is Principal (or
  "Principle") gets the `principal` role. The migration sets it for existing
  staff; saving the staff list keeps it. The principal signs in on the mobile
  app (not the website) and gets an Office menu there. It covers students
  (adding, editing, parent app logins), fees (recording payments, receipts),
  staff attendance and leave approval, holidays, notices and reports. Changes
  appear in the portal: records within a minute, students when the page is
  reloaded.
- **Notifications.** The principal sends notices to everyone, all parents, all
  staff or one class. A teacher sends notices to their own class. They appear
  in everyone's app inbox.
- **Homework.** Homework now has a due date (default: the next day). At 8 PM
  India time the server reminds each parent whose child has homework posted
  today or due tomorrow: "Is Parth's homework done?". Parents answer Done or
  Not yet, and the teacher sees each child's answer.

Phone push (notifications on the lock screen) uses Firebase Cloud Messaging.
Without it, notifications only appear in the app's inbox. To turn it on:

1. In the Firebase console (console.firebase.google.com), open the project.
   Go to Project settings → Service accounts → Generate new private key. This
   downloads a JSON key file.
2. Copy the key file to the server, outside the git clone, and make it
   readable by the site only:

   ```
   mkdir -p /etc/vellora
   # upload the file as /etc/vellora/firebase-service-account.json, then:
   chmod 600 /etc/vellora/firebase-service-account.json
   ```

3. Add the file's path to `.env`, then run `pm2 restart <name>`:

   ```
   FIREBASE_SERVICE_ACCOUNT_FILE=/etc/vellora/firebase-service-account.json
   ```

Never commit the key file or paste its contents anywhere. Anyone holding it
can send notifications to the school's app users.

## Notifications on the website and fee reminders (migration 006)

Run the migrations as in "Later updates" before restarting.

- **Notifications tab** in the admin portal: send a notice to everyone, all
  parents, all staff or one class (the same as the principal does in the
  app), and see the notices sent in the last 90 days.
- **Fee due dates**, on the same tab and in the principal's app (Office →
  Fee due dates): one due date per fee slot for the whole school. Parents
  see the due dates on their child's fees in the app.
- **Fee reminders**: each day at 10 AM India time, every parent whose child's
  next unpaid fee slot is due gets a reminder in the app and on their phone:
  3 days before the due date, on the due date, and every 7 days after it
  while it stays unpaid. Tapping it opens the child's fees with the Pay
  button. A slot without a due date gets no reminders. Set the dates again
  for each new school year.

New API (admin cookie or principal's app): `GET /api/notifications/sent`,
`POST /api/notifications`, `GET|POST /api/fees/due-dates`.

## Punch in/out at school, student attendance, messages and more (migration 007)

Run the migrations as in "Later updates" before restarting. Then:

1. **Make the backup folder** (once):

   ```
   mkdir -p /var/backups/vellora && chmod 700 /var/backups/vellora
   ```

2. **Check that backups work** with the database user from `.env`. In the
   admin portal open **Backups** and press **Back up now**. If it fails, the
   message says why; usually `mysqldump` is missing (`apt install
   mysql-client`) or the database user lacks SELECT on `vellora_db`.

3. **Install the new app (2.3.0) on staff phones.** Punching in and out now
   needs the phone's location, so older app versions cannot punch in until
   they are updated.

Optional `.env` settings (then `pm2 restart <name>`):

```
# The school's position and how close staff must be to punch in or out.
# The defaults are the school on Handewadi Rd (plus code 7JCMFWGJ+FM), 150 m.
SCHOOL_LAT=18.4761875
SCHOOL_LNG=73.9316875
SCHOOL_RADIUS_M=150
# Where the nightly backups are kept (the newest 30).
BACKUP_DIR=/var/backups/vellora
```

What is new:

- **Punch in and punch out** in the app, only within 150 m of the school. The
  phone's location is checked once, at each punch, and a fake-location app is
  refused. The portal's Staff Attendance shows In → Out.
- **Student attendance**: class teachers mark Present / Absent / Late / Leave
  in the app (the last 7 days); parents of a child marked absent today get a
  notification. The principal sees every class in the app; the portal has a
  **Student Attendance** tab with a monthly register. Parents see this
  month's attendance on their child's page.
- **Messages**: one conversation per child between the parents and the class
  teacher. The principal can read and reply. New messages pop up on phones.
- **Certificates & ID cards**: bonafide and school leaving certificates with
  a numbered register, and ID cards (10 to an A4 page), in the portal and the
  principal's app.
- **Admissions**: the website's enquiry form now also saves the enquiry (it
  still opens WhatsApp) and notifies the principal. Follow up, and **Admit**
  to create the student with the class's fees.
- **Inventory**: items, stock in, issue, corrections and history.
- **Backups**: each night at 2 AM the server saves the database and the
  uploaded homework photos to `BACKUP_DIR` and keeps the newest 30. The
  portal's **Backups** tab (admins only) makes one now and downloads them.
  Download one every week and keep it off the server.

## Marketing Studio (migration 008)

Run the migrations and `npm ci --omit=dev` as in "Later updates" (this update
adds the `qrcode-generator` package), then restart. The website's Marketing
Studio tab now keeps campaigns on the server, with ready templates (English,
Marathi, Hindi), posters in four sizes, a photo library and a tracking link
per campaign: `https://www.vellorapreschool.com/go/<code>` (also the poster's
QR code) counts a visit and opens the enquiry form, and enquiries sent from it
are counted for the campaign. Uploaded photos and saved posters are kept in
`UPLOADS_DIR/marketing` (included in the nightly backup with the other
uploads). Optional: `PUBLIC_SITE_URL=https://www.vellorapreschool.com` in
`.env` fixes the address printed in links and QR codes; without it the
address the office used to open the portal is used.

## Daily AI poster, templates in the app (migration 009)

This update adds the `@anthropic-ai/sdk` package and migration 009:

```bash
cd /var/www/vellora/vellora
git pull origin main
npm ci --omit=dev
for f in db/migrations/*.sql; do mysql vellora_db < "$f"; done
nano .env              # add ANTHROPIC_API_KEY=... (see below)
pm2 restart vellora --update-env
```

- **API key.** Create a key at console.anthropic.com (Settings, API keys) and
  put it in `.env` as `ANTHROPIC_API_KEY=...`. Never paste it in chat, email
  or git. Without a key the AI poster panel says so and everything else works.
- **Two models (migration 010).** Daily posters, Refresh and Design use
  `POSTER_AI_MODEL` (default `claude-haiku-5-5`, about US$0.01 a poster).
  The "⭐ Premium design" button redesigns the idea on show with
  `POSTER_AI_PREMIUM_MODEL` (default `claude-opus-5-5`, about US$0.30); the
  portal and app ask before using it. `POSTER_AI_EFFORT` and
  `POSTER_AI_PREMIUM_EFFORT` are optional (default `medium`). Leave all four
  empty to use the defaults.
- **When it runs.** Every morning from 6 AM India time the server designs one
  poster for the day (and one for the extra occasion, if the planner has one)
  from option 1 of `data/poster-planner.json.gz`. Refresh in the portal or the
  app designs the next of the day's 10 ideas.
- **Files.** Posters are kept in `UPLOADS_DIR/marketing/daily` (backed up with
  the other uploads).
- **Layout.** Instagram square (1080 × 1080): the month's admission tag and
  the admissions year at the top left, the school logo on a white tile in the
  upper-right corner, then the day's heading, a second text (a quote, tip or
  riddle), the month's marketing line and the phone number.
- **Monthly marketing.** Every poster is an admissions advert as well as the
  day's post. `MARKETING` in `poster-guide.js` sets, per month, the tag
  ("ADMISSION OPEN" Jan–Aug and Dec, "MID-TERM ADMISSION OPEN" Oct–Nov,
  "MID-TERM ADMISSION" in Sep), the line above the footer and in the caption,
  and the selling point. The year is the session starting (Jan–Mar) or under
  way (Apr–Nov) in that year's April; December books next April's. The design
  details for each idea (layout, drawing, colours, decorations, mood, second
  text) also live in `poster-guide.js`. To see or change them row by row, run
  `python scripts/export-upgraded-planner.py Planner.xlsx Planner_upgraded.xlsx`,
  edit the new columns, open and save it in Excel, then convert it with
  `scripts/poster-planner-to-json.py` as usual; a value typed there wins. The
  logo is used exactly as supplied:
  put the full logo (elephant and VELLORA lettering, PNG, at least 600 px)
  at `assets/poster-logo.png`, or name another file with `POSTER_LOGO_FILE`.
  Without it the elephant mascot is used and the school name goes in the
  footer.
- **Fonts.** After the first poster, open it and check the Hindi/Marathi text
  and the rounded headings look right. If letters show as boxes, install
  fonts: `apt install fonts-noto-core fonts-noto-extra` and restart.
- **Marketing teacher.** In the mobile app, App logins, turn on "Can use
  Marketing" for a staff member to let them use the Marketing screen.
- **New planner.** To load a new year's Excel planner run
  `python3 scripts/poster-planner-to-json.py <planner.xlsx>` and commit
  `data/poster-planner.json.gz`.