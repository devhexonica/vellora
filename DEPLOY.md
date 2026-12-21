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
