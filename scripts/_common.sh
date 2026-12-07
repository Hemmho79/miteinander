#!/bin/bash

#=================================================
# COMMON VARIABLES AND CUSTOM HELPERS
#=================================================

# Database file inside the data dir (SQLite). The app creates it on first start.
db_file() {
    echo "$data_dir/miteinander.db"
}

# Install the production dependencies as the app user.
install_node_dependencies() {
    pushd "$install_dir" > /dev/null
    ynh_hide_warnings ynh_exec_as_app npm ci --omit=dev --no-audit --no-fund --cache="$install_dir/.npm-cache"
    rm -rf "$install_dir/.npm-cache"
    popd > /dev/null
}

# Create the optional secrets file once; the admin fills it in later (doc/ADMIN.md).
ensure_secrets_file() {
    if [ ! -f "$data_dir/secrets.env" ]; then
        cat > "$data_dir/secrets.env" <<'EOF'
# Optional secrets, read by the service (EnvironmentFile). One KEY=value per line.
# STRIPE_SECRET_KEY=
# STRIPE_WEBHOOK_SECRET=
# GOOGLE_CLIENT_ID=
# GOOGLE_CLIENT_SECRET=
EOF
    fi
    # App keys (M3): passphrase/token hashing and encryption of answers and names at rest.
    # Generated once; losing MT_DATA_KEY makes stored answers unreadable, so it is part of the backup.
    local key
    for key in MT_HASH_KEY MT_DATA_KEY; do
        if ! grep -q "^${key}=" "$data_dir/secrets.env"; then
            echo "${key}=$(openssl rand -base64 32)" >> "$data_dir/secrets.env"
        fi
    done
    chown "$app:$app" "$data_dir/secrets.env"
    chmod 600 "$data_dir/secrets.env"
}
