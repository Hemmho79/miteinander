package app.miteinander.twa;

import android.content.Context;
import android.content.SharedPreferences;

/**
 * The server this app opens. A build for one operator has it built in (mtHost); the general test
 * build asks once at first start and keeps it on this device only. Nothing else is stored.
 */
final class Server {
    private static final String PREFS = "server";
    private static final String KEY = "host";

    private Server() {}

    static String host(Context c) {
        String built = c.getString(R.string.host);
        if (!built.isEmpty()) return built;
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, null);
    }

    static void save(Context c, String host) {
        SharedPreferences.Editor e = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit();
        e.putString(KEY, host).apply();
    }

    /** A plain host name like app.example.org, optionally typed with https:// or a trailing slash. */
    static String clean(String input) {
        String h = input.trim().toLowerCase(java.util.Locale.ROOT);
        if (h.startsWith("https://")) h = h.substring(8);
        while (h.endsWith("/")) h = h.substring(0, h.length() - 1);
        return h.matches("^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$") ? h : null;
    }
}
