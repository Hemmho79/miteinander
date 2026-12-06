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
    # Explicit PATH: the nodejs resource installs Node outside the default PATH.
    ynh_hide_warnings ynh_exec_as_app env PATH="$path_with_nodejs" npm ci --omit=dev --no-audit --no-fund --cache="$install_dir/.npm-cache"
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
    chown "$app:$app" "$data_dir/secrets.env"
    chmod 600 "$data_dir/secrets.env"
}
