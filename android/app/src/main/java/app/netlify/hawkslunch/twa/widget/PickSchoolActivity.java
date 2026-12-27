// Which school a widget shows. It opens when a widget says "Tap to pick a school", or from the phone's own
// widget settings. While there is only one school there's nothing to pick: it closes again at once.
package app.netlify.hawkslunch.twa.widget;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProviderInfo;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.View;
import android.view.ViewGroup;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

import java.util.List;

public class PickSchoolActivity extends Activity {
    private int widget;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        widget = getIntent().getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
        AppWidgetProviderInfo info = AppWidgetManager.getInstance(this) == null ? null : AppWidgetManager.getInstance(this).getAppWidgetInfo(widget);
        if (info == null || !getPackageName().equals(info.provider.getPackageName())) { finish(); return; }   // not one of ours
        // Going back without picking keeps the widget.
        setResult(RESULT_OK, new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widget));

        List<School> have = MenuWidget.cachedSchools(this);
        if (choice(have)) { show(have); return; }
        new Thread(() -> {
            List<School> fresh = MenuWidget.downloadSchools(getApplicationContext());
            runOnUiThread(() -> {
                if (isFinishing() || isDestroyed()) return;
                if (choice(fresh)) show(fresh);
                else { MenuWidget.refreshFromApp(this); finish(); }
            });
        }).start();
    }

    /** Something to pick: several schools, or one that isn't the one this widget had. */
    private boolean choice(List<School> list) {
        String now = MenuWidget.chosen(this, widget);
        return list != null && (list.size() > 1 || (list.size() == 1 && now != null && School.find(list, now) == null));
    }

    private void pick(School s) {
        MenuWidget.choose(this, widget, s.id);
        MenuWidget.refreshFromApp(this);
        finish();
    }

    private void show(List<School> schools) {
        boolean dark = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        int back = dark ? 0xFF121314 : 0xFFECEDEE, ink = dark ? Color.WHITE : 0xFF17181A;
        LinearLayout list = new LinearLayout(this);
        list.setOrientation(LinearLayout.VERTICAL);
        list.setPadding(dp(16), dp(28), dp(16), dp(24));
        TextView title = words("Which school?", 32, ink);
        title.setPadding(dp(2), 0, 0, dp(14));
        list.addView(title);
        String now = MenuWidget.chosen(this, widget);
        for (School s : schools) {
            LinearLayout row = new LinearLayout(this);
            row.setOrientation(LinearLayout.VERTICAL);
            row.setPadding(dp(18), dp(16), dp(18), dp(16));
            GradientDrawable card = new GradientDrawable();
            card.setColor(s.main);
            card.setCornerRadius(dp(22));
            if (s.id.equals(now)) card.setStroke(dp(3), s.high);
            row.setBackground(card);
            row.addView(words(s.name, 21, Color.WHITE));
            if (!s.town.isEmpty()) {
                TextView town = words(s.town, 14, 0xDDFFFFFF);
                town.setTypeface(Typeface.DEFAULT);
                row.addView(town);
            }
            row.setClickable(true);
            row.setFocusable(true);
            row.setSelected(s.id.equals(now));
            row.setContentDescription(s.town.isEmpty() ? s.name : s.name + ", " + s.town);
            row.setOnClickListener(v -> pick(s));
            LinearLayout.LayoutParams at = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            at.bottomMargin = dp(10);
            list.addView(row, at);
        }
        ScrollView page = new ScrollView(this);
        page.setBackgroundColor(back);
        page.setFillViewport(true);
        page.addView(list);
        ViewCompat.setOnApplyWindowInsetsListener(page, (View v, WindowInsetsCompat all) -> {
            Insets bars = all.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            return all;
        });
        setContentView(page);
        ViewCompat.requestApplyInsets(page);
    }

    private TextView words(String text, int size, int color) {
        TextView t = new TextView(this);
        t.setText(text);
        t.setTextColor(color);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, size);
        t.setTypeface(Typeface.DEFAULT_BOLD);
        return t;
    }

    private int dp(int n) { return Math.round(n * getResources().getDisplayMetrics().density); }
}
