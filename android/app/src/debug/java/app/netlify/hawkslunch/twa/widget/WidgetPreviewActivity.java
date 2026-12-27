// Debug builds only (not in the Play bundle): draws the home-screen widgets with today's real
// menu, at roughly their home-screen sizes, so they can be screenshotted in an emulator
// (.github/workflows/android-preview.yml).
package app.netlify.hawkslunch.twa.widget;

import android.app.Activity;
import android.graphics.Color;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.View;
import android.widget.LinearLayout;
import android.widget.RemoteViews;
import android.widget.ScrollView;
import android.widget.TextView;

import java.time.ZonedDateTime;

public class WidgetPreviewActivity extends Activity {
    private LinearLayout box;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(0xFF3A4A5A);   // like a home-screen wallpaper
        box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(dp(16), dp(40), dp(16), dp(16));
        scroll.addView(box);
        setContentView(scroll);
        label("Loading the menu…");
        new Thread(() -> {
            MenuWidget.downloadMenu(this, School.HELLGATE);
            final Menu menu = MenuWidget.cached(this, School.HELLGATE);
            runOnUiThread(() -> show(menu));
        }).start();
    }

    private void show(Menu menu) {
        box.removeAllViews();
        ZonedDateTime now = Menu.now();
        if (getIntent().hasExtra("hour")) now = now.withHour(getIntent().getIntExtra("hour", 9));
        MenuWidget.Look look = new MenuWidget.Look(School.HELLGATE, false, getString(app.netlify.hawkslunch.twa.R.string.appName));
        add("Thin (2x1)", new MenuWidget.LunchWidget().render(this, look, menu, now), 170, 64);
        add("Small", new MenuWidget.TodayWidget().render(this, look, menu, now), 170, 170);
        add("Medium", new MenuWidget.DayWidget().render(this, look, menu, now), 360, 170);
        add("Large", new MenuWidget.WeekWidget().render(this, look, menu, now), 360, 360);
    }

    private void add(String name, RemoteViews rv, int w, int h) {
        label(name);
        View v = rv.apply(this, box);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(dp(w), dp(h));
        lp.bottomMargin = dp(18);
        box.addView(v, lp);
    }

    private void label(String text) {
        TextView t = new TextView(this);
        t.setText(text);
        t.setTextColor(Color.WHITE);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        t.setPadding(0, 0, 0, dp(6));
        box.addView(t);
    }

    private int dp(int v) { return Math.round(v * getResources().getDisplayMetrics().density); }
}
