export APP_FUNKWHALE_DB_PASSWORD="$(derive_entropy "${app_entropy_identifier}-db-password")"
export APP_FUNKWHALE_REDIS_PASSWORD="$(derive_entropy "${app_entropy_identifier}-redis-password")"
export APP_FUNKWHALE_SECRET_KEY="$(derive_entropy "${app_entropy_identifier}-django-secret-key")"

# Hostnames for LAN, Tailscale and other alternate addresses (ports are stripped by Django).
local_ips=$(hostname --all-ip-addresses 2> /dev/null | tr ' ' ',' | sed 's/,$//') || local_ips=""
export APP_FUNKWHALE_LOCAL_IPS="${local_ips}"
