# Funkwhale on Umbrel

Funkwhale is a self-hosted, federated platform for listening to music and podcasts. This package runs Funkwhale 2.0.18 on umbrelOS with PostgreSQL, Redis, a Celery worker, and Celery beat.

## First launch

Open Funkwhale at:

```text
http://umbrel.local:30015
```

Sign in with the credentials shown in Umbrel:

- **Username:** `umbrel`
- **Password:** the Funkwhale app password shown by Umbrel

The database, static files, and initial superuser are created automatically on first start. Upload music through the Funkwhale web interface.

## App settings

Settings are available in Umbrel under **Funkwhale → Settings → Environment variables**.

| Variable                        | Default                   | Description                                                                                                                                                                                          |
| ------------------------------- | ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `FUNKWHALE_HOSTNAME`            | `<umbrel-hostname>:30015` | Canonical hostname (and non-default port) users open Funkwhale with. **Do not include `http://` or `https://`.** Leave empty for the local Umbrel URL.                                               |
| `FUNKWHALE_PROTOCOL`            | `http`                    | `http` for local access or `https` when using Cloudflare Tunnel or another HTTPS reverse proxy.                                                                                                      |
| `FUNKWHALE_EXTRA_ALLOWED_HOSTS` | empty                     | Optional comma-separated list of additional hostnames/IPs accepted by Funkwhale, such as Tailscale MagicDNS or local addresses. **No scheme and no spaces.** Include `:30015` for non-default ports. |

Example for allowing both the local URL and Tailscale MagicDNS while keeping the local URL canonical:

```yaml
FUNKWHALE_HOSTNAME: ""
FUNKWHALE_PROTOCOL: http
FUNKWHALE_EXTRA_ALLOWED_HOSTS: umbrel.my-random-tailscale-domain.ts.net:30015,umbrel.local:30015
```

Notes:

- `FUNKWHALE_HOSTNAME` is part of the pod's federation identity. Changing it later requires a migration; see [Changing the main domain](#changing-the-main-domain).
- Funkwhale derives its Django CSRF trusted origins from the configured protocol and allowed hosts. If `FUNKWHALE_PROTOCOL=https`, use the HTTPS URL for browser login. Browsers posting login forms over plain local HTTP may get CSRF origin errors.

## Public access with Cloudflare Tunnel

Point the Cloudflare Tunnel public hostname at Umbrel. The route behavior depends on whether Umbrel login is enabled for Funkwhale:

### Recommended: disable Umbrel login for Funkwhale

In Umbrel, open **Funkwhale → Settings** and turn off **Require Umbrel login**. Keep the Cloudflare Tunnel Service URL as:

```text
http://umbrel.local:30015
```

Funkwhale's own login still protects the web UI and API, and public/federated routes work without Umbrel's auth redirect.

### Alternative: keep Umbrel login

Umbrel's app login redirects unauthenticated browsers to port `2000` (`:2000/app-auth/...`), which a normal Cloudflare Tunnel hostname does not expose. If you want to keep Umbrel login for local access, point the Cloudflare route directly at Funkwhale's front container instead:

```text
http://cas-funkwhale_front_1:80
```

This bypasses Umbrel auth only on the public hostname; local `http://umbrel.local:30015` remains behind Umbrel login.

When using Cloudflare Tunnel, set:

```yaml
FUNKWHALE_HOSTNAME: funkwhale.mydomain.com
FUNKWHALE_PROTOCOL: https
```

Use your real hostname in place of `funkwhale.mydomain.com`. The same hostname must be reachable over HTTPS.

## Subsonic clients (Symfonium, etc.)

Funkwhale supports a subset of the Subsonic API under `/rest/*`. Symfonium works with it using a dedicated Subsonic password:

1. In Funkwhale, open your account/avatar menu → **Settings**.
2. Scroll to **Subsonic API password** and click **Request a password**.
3. Copy the generated password.
4. In Symfonium: **Settings → Manage media providers → Add media provider → (Open) Subsonic / Navidrome**.
5. Enter:
   - **Server URL:** `https://funkwhale.mydomain.com/` (or `http://umbrel.local:30015/` locally)
   - **Authentication:** Account
   - **Login:** `umbrel`
   - **Password:** the Subsonic API password from step 3
6. If syncing fails or is very slow, try **Compatibility mode (Very slow sync)** in Symfonium's provider options.

The `/rest/*` path is whitelisted in Umbrel's app proxy, so Subsonic clients do not require an Umbrel browser session.

## Changing the main domain

Funkwhale ties its federation IDs to the instance URL. Changing the URL after installation is possible, but it is irreversible for federation data unless you have a database backup. The examples below migrate from `http://umbrel.local:30015` to `https://funkwhale.mydomain.com`. Replace those values with your old and new URLs.

Starting with package version `2.0.18-patch.2`, changing `FUNKWHALE_HOSTNAME` or `FUNKWHALE_PROTOCOL` in Umbrel triggers the migration automatically during the next app restart. The one-shot `migrate` container stores the last canonical URL in `data/config/last-url`; when it changes, it runs the equivalent of `fix_federation_ids`, updates actor domain references, removes the old local domain row, and only then starts the API and workers.

### Automatic migration

1. Make the new domain reach Funkwhale through Cloudflare Tunnel (or another HTTPS reverse proxy). See [Public access with Cloudflare Tunnel](#public-access-with-cloudflare-tunnel).
2. Back up the database first (recommended):
   ```sh
   sudo docker exec cas-funkwhale_postgres_1 pg_dump -U funkwhale -d funkwhale > ~/funkwhale-db-backup.sql
   ```
3. In Umbrel → Funkwhale → Settings, set the new values and save:
   ```yaml
   FUNKWHALE_HOSTNAME: funkwhale.mydomain.com
   FUNKWHALE_PROTOCOL: https
   FUNKWHALE_EXTRA_ALLOWED_HOSTS: umbrel.local:30015,umbrel.my-random-tailscale-domain.ts.net:30015
   ```
   No `http://` or `https://` in the hostname values.
4. Wait for the app to restart. Check the migrate container logs for:
   ```text
   Canonical URL changed from http://umbrel.local:30015 to https://funkwhale.mydomain.com; migrating federation IDs
   ```
5. Verify:
   ```sh
   curl -fsSL 'https://funkwhale.mydomain.com/rest/ping.view?f=json'
   ```
   Update clients such as Symfonium to the new server URL.

### Manual migration (fallback / older versions)

Use the manual steps below if the automatic migration fails or if you are recovering an existing installation that predates `2.0.18-patch.2`.

> **Warning:** Back up the database before running commands with `--no-dry-run`. `fix_federation_ids --no-dry-run` modifies federation IDs in the database and is not automatically rollback-safe.

#### 1. Back up

```sh
sudo docker exec cas-funkwhale_postgres_1 pg_dump -U funkwhale -d funkwhale > ~/funkwhale-db-backup.sql
sudo tar czf ~/cas-funkwhale-media-backup.tar.gz \
  -C /home/umbrel/umbrel/app-data/cas-funkwhale data/media data/music
```

#### 2. Verify the old canonical URL

```sh
sudo docker exec cas-funkwhale_api_1 sh -c \
  'echo "$FUNKWHALE_PROTOCOL://$FUNKWHALE_HOSTNAME"'
```

This should print the old URL, for example `http://umbrel.local:30015`.

#### 3. Configure the tunnel and new settings

1. Make the new domain reach Funkwhale through Cloudflare Tunnel (or another HTTPS reverse proxy). See [Public access with Cloudflare Tunnel](#public-access-with-cloudflare-tunnel).
2. In Umbrel → Funkwhale → Settings, set:

```yaml
FUNKWHALE_HOSTNAME: funkwhale.mydomain.com
FUNKWHALE_PROTOCOL: https
FUNKWHALE_EXTRA_ALLOWED_HOSTS: umbrel.local:30015,umbrel.my-random-tailscale-domain.ts.net:30015
```

No `http://` or `https://` in the hostname values. Save and wait for the app to restart.

#### 4. Replace federation IDs in the database

Dry run first and check the reported counts:

```sh
sudo docker exec cas-funkwhale_api_1 \
  funkwhale-manage fix_federation_ids \
  http://umbrel.local:30015 https://funkwhale.mydomain.com
```

Then apply:

```sh
sudo docker exec cas-funkwhale_api_1 \
  funkwhale-manage fix_federation_ids \
  http://umbrel.local:30015 https://funkwhale.mydomain.com \
  --no-dry-run --no-input
```

#### 5. Update actor domain references

`fix_federation_ids` updates actor `fid` and URL fields but does **not** update `federation_actor.domain_id`. Until the actor domain is updated, Funkwhale may think the local service actor is missing and try to create a duplicate service actor.

```sh
sudo docker exec cas-funkwhale_api_1 funkwhale-manage shell -c "
from funkwhale_api.federation.models import Domain, Actor
domain, _ = Domain.objects.get_or_create(name='funkwhale.mydomain.com')
Actor.objects.update(domain=domain)
for a in Actor.objects.order_by('id'):
    print(a.id, a.preferred_username, a.domain_id, a.fid)
"
```

Remove the old local domain row once no actors reference it:

```sh
sudo docker exec cas-funkwhale_api_1 funkwhale-manage shell -c "
from funkwhale_api.federation.models import Domain
print(Domain.objects.filter(name='umbrel.local:30015').delete())
"
```

#### 6. If `fix_federation_ids` fails with `duplicate key ... federation_actor_url_key`

After restarting with the new hostname, Funkwhale may create a new `service` actor with the new URL before the migration runs. This leaves two service actors: the old one with the old URL and a new duplicate with the new URL. The `fix_federation_ids` command then fails when updating actor IDs.

Inspect the actors:

```sh
sudo docker exec cas-funkwhale_postgres_1 psql -U funkwhale -d funkwhale -x -c "
SELECT id, preferred_username, domain_id, fid, outbox_url, shared_inbox_url
FROM federation_actor
ORDER BY id;"
```

Check whether the new duplicate service actor is referenced by any foreign key before deleting it:

```sh
sudo docker exec -i cas-funkwhale_postgres_1 psql -U funkwhale -d funkwhale <<'SQL'
DO $$
DECLARE
  r record;
  c_new bigint;
BEGIN
  FOR r IN
    SELECT tc.table_name, kcu.column_name
    FROM information_schema.table_constraints tc
    JOIN information_schema.key_column_usage kcu
      ON tc.constraint_name = kcu.constraint_name
     AND tc.table_schema = kcu.table_schema
    JOIN information_schema.constraint_column_usage ccu
      ON ccu.constraint_name = tc.constraint_name
     AND ccu.table_schema = tc.table_schema
    WHERE tc.constraint_type = 'FOREIGN KEY'
      AND ccu.table_name = 'federation_actor'
  LOOP
    EXECUTE format(
      'SELECT count(*) FILTER (WHERE %I = <new-duplicate-actor-id>) FROM %I',
      r.column_name, r.table_name
    ) INTO c_new;
    IF c_new > 0 THEN
      RAISE NOTICE '% . %: references=%', r.table_name, r.column_name, c_new;
    END IF;
  END LOOP;
END $$;
SQL
```

If no references are printed, delete the unreferenced duplicate and rerun `fix_federation_ids` with the same old/new URLs (already-migrated music rows will show `0` and be skipped):

```sh
sudo docker exec cas-funkwhale_postgres_1 psql -U funkwhale -d funkwhale \
  -c "DELETE FROM federation_actor WHERE id = <new-duplicate-actor-id>;"

sudo docker exec cas-funkwhale_api_1 \
  funkwhale-manage fix_federation_ids \
  http://umbrel.local:30015 https://funkwhale.mydomain.com \
  --no-dry-run --no-input
```

Then finish with [Step 5](#5-update-actor-domain-references).

#### 7. Restart and verify

Restart Funkwhale from the Umbrel UI, then verify:

```sh
curl -fsSL 'https://funkwhale.mydomain.com/rest/ping.view?f=json'
```

The response should contain `"status":"ok"` and `"funkwhaleVersion":"2.0.18"`. Sign in at `https://funkwhale.mydomain.com/`, and update any clients such as Symfonium to the new server URL.

Post-migration notes:

- Update bookmarks, browser PWA installs, and client server URLs to the new HTTPS address.
- Federation peers may take time to refetch the new actor URLs; remote follows/caches referencing the old URL may be stale.
- Local plain-HTTP browser access may fail CSRF checks once `FUNKWHALE_PROTOCOL=https`; use the HTTPS domain for browser logins.
