package app.miteinander.twa;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.view.View;
import android.widget.Button;
import android.widget.EditText;
import android.widget.TextView;

/** Launcher: opens the app at its server, or asks once for the server address. */
public class StartActivity extends Activity {
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        if (Server.host(this) != null) {
            open();
            return;
        }
        setContentView(R.layout.activity_start);
        EditText input = findViewById(R.id.host);
        TextView error = findViewById(R.id.error);
        Button go = findViewById(R.id.go);
        go.setOnClickListener((View v) -> {
            String host = Server.clean(input.getText().toString());
            if (host == null) {
                error.setVisibility(View.VISIBLE);
                return;
            }
            Server.save(this, host);
            open();
        });
    }

    private void open() {
        startActivity(new Intent(this, MainActivity.class));
        finish();
    }
}
