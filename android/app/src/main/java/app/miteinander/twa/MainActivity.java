package app.miteinander.twa;

import android.net.Uri;

import com.google.androidbrowserhelper.trusted.LauncherActivity;

/** The Trusted Web Activity at the chosen server. */
public class MainActivity extends LauncherActivity {
    @Override
    protected Uri getLaunchingUrl() {
        return Uri.parse("https://" + Server.host(this) + "/");
    }
}
