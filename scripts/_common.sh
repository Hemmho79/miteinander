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
    # ynh_exec_as_app already puts the Node version of the nodejs resource on the PATH.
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
    chown "$app:$app" "$data_dir/secrets.env"
    chmod 600 "$data_dir/secrets.env"
}

# The service writes to /var/log/$app/$app.log (conf/systemd.service). Make sure the folder exists.
ensure_log_dir() {
    mkdir -p "/var/log/$app"
    chown "$app:$app" "/var/log/$app"
}

# A PWA needs its own origin: refuse installation below a sub-path such as /miteinander.
require_root_path() {
    if [ "$path" != "/" ]; then
        echo "miteinander must be installed at the root of a (sub)domain, path '/'. Chosen path: $path" >&2
        exit 1
    fi
}
