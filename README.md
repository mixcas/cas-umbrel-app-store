# Cas Umbrel App Store

An unofficial personal community app store for [umbrelOS](https://umbrel.com), maintained by Cas. This store is not affiliated with or endorsed by Umbrel.

## Install

Add this repository to umbrelOS as a community app store:

1. Open **Settings → Community App Stores** in umbrelOS.
2. Click **Add**.
3. Enter the repository URL: `https://github.com/mixcas/cas-umbrel-app-store`
4. Install apps from the Cas Umbrel App Store in the umbrelOS App Store.

## Apps

| App ID | App | Description | Status |
| --- | --- | --- | --- |
| `cas-funkwhale` | Funkwhale | A platform for all your audio — listen to music and podcasts from your browser or compatible apps. | Experimental — not yet tested on a real Umbrel environment. |

## For maintainers

- The store ID is `cas` (set in `umbrel-app-store.yml`). App IDs and their top-level folder names must start with `cas-`.
- Each app lives in its own top-level folder containing at least `umbrel-app.yml` and `docker-compose.yml`.
- Packaging references:
  - [Umbrel Community App Store template](https://github.com/getumbrel/umbrel-community-app-store)
  - [Official Umbrel Apps repository](https://github.com/getumbrel/umbrel-apps) — see its `README.md` and `AGENTS.md` for packaging rules.

## Credits

This store was initialized from the [Umbrel Community App Store template](https://github.com/getumbrel/umbrel-community-app-store).
