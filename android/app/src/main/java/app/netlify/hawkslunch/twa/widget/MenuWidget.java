// Hawks Lunch home-screen widgets: small (lunch), medium (breakfast and lunch) and large (the week).
// Like the iPhone widgets, they show the same day the app shows on top: today until 2 PM, then the
// next school day. The widget downloads menu.json itself and keeps a copy, so it works offline.
package app.netlify.hawkslunch.twa.widget;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.view.View;
import android.widget.RemoteViews;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.ZonedDateTime;
import java.util.Locale;

import app.netlify.hawkslunch.twa.LauncherActivity;
import app.netlify.hawkslunch.twa.R;

public abstract class MenuWidget extends AppWidgetProvider {

    /** Redraw at the moments the day shown changes (2 PM and midnight in Montana). */
    static final String ACTION_TICK = "app.netlify.hawkslunch.twa.WIDGET_TICK";
    /** Download a new menu at most this often (each widget size asks on its own schedule). */
    static final long FRESH_MS = 30 * 60 * 1000L;

    static final int GOLD = 0xFFF2C200;
    static final int WHITE = Color.WHITE;
    static final int WHITE_80 = 0xCCFFFFFF;
    static final int WHITE_70 = 0xB3FFFFFF;

    /** Draws this widget size for a menu (null = no menu downloaded yet). */
    abstract RemoteViews render(Context c, Menu menu, ZonedDateTime now);

    @Override
    public void onUpdate(Context c, AppWidgetManager mgr, int[] ids) {
        refreshInBackground(c);
    }

    @Override
    public void onReceive(Context c, Intent intent) {
        if (ACTION_TICK.equals(intent.getAction())) refreshInBackground(c);
        else super.onReceive(c, intent);
    }

    private void refreshInBackground(Context context) {
        final Context c = context.getApplicationContext();
        final PendingResult done = goAsync();
        new Thread(() -> {
            try { refreshAll(c); } finally { done.finish(); }
        }).start();
    }

    /** Draws every Hawks Lunch widget from the saved menu, downloads a new one if it's stale, and draws again. */
    static void refreshAll(Context c) {
        Menu have = cached(c);
        drawAll(c, have);
        File f = cacheFile(c);
        if (have == null || System.currentTimeMillis() - f.lastModified() > FRESH_MS) {
            Menu fresh = download(c);
            if (fresh != null) { drawAll(c, fresh); have = fresh; }
        }
        // Phones often block downloads for apps in the background (battery saver, data saver). With no
        // menu at all, try again soon instead of waiting for the next 2 PM or midnight.
        scheduleNextTick(c, have == null);
    }

    /** Called when the app opens: it's on screen, so the download is allowed. Covers "Tap to open". */
    public static void refreshFromApp(Context context) {
        final Context c = context.getApplicationContext();
        if (AppWidgetManager.getInstance(c) == null) return;
        new Thread(() -> {
            try { refreshAll(c); } catch (Exception ignored) { }
        }).start();
    }

    static void drawAll(Context c, Menu menu) {
        AppWidgetManager mgr = AppWidgetManager.getInstance(c);
        ZonedDateTime now = Menu.now();
        MenuWidget[] kinds = {new LunchWidget(), new TodayWidget(), new DayWidget(), new WeekWidget()};
        for (MenuWidget w : kinds) {
            int[] ids = mgr.getAppWidgetIds(new ComponentName(c, w.getClass()));
            if (ids.length == 0) continue;
            RemoteViews v = w.render(c, menu, now);
            v.setOnClickPendingIntent(R.id.widget_root, openApp(c));
            mgr.updateAppWidget(ids, v);
        }
    }

    static PendingIntent openApp(Context c) {
        Intent i = new Intent(c, LauncherActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(c, 0, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    /** Wakes the widgets just after the next 2 PM or midnight in Montana, or in 15 minutes to retry (inexact is fine). */
    static void scheduleNextTick(Context c, boolean retrySoon) {
        ZonedDateTime now = Menu.now();
        ZonedDateTime two = now.toLocalDate().atTime(Menu.SWITCH_HOUR, 0).atZone(Menu.TZ);
        ZonedDateTime next = now.isBefore(two) ? two : now.toLocalDate().plusDays(1).atStartOfDay(Menu.TZ);
        if (retrySoon && now.plusMinutes(15).isBefore(next)) next = now.plusMinutes(15);
        Intent i = new Intent(c, TodayWidget.class).setAction(ACTION_TICK);
        PendingIntent pi = PendingIntent.getBroadcast(c, 1, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        if (am != null) am.set(AlarmManager.RTC, next.toInstant().toEpochMilli() + 60_000, pi);
    }

    // ---------- The menu file ----------

    static File cacheFile(Context c) { return new File(c.getFilesDir(), "menu.json"); }

    static Menu cached(Context c) {
        try {
            File f = cacheFile(c);
            if (!f.exists()) return null;
            return Menu.parse(new String(readAll(new java.io.FileInputStream(f)), StandardCharsets.UTF_8));
        } catch (Exception e) {
            return null;
        }
    }

    static Menu download(Context c) {
        HttpURLConnection con = null;
        try {
            con = (HttpURLConnection) new URL(Menu.URL).openConnection();
            con.setConnectTimeout(8000);
            con.setReadTimeout(8000);
            con.setRequestProperty("Accept", "application/json");
            if (con.getResponseCode() != 200) return null;
            byte[] data = readAll(con.getInputStream());
            String json = new String(data, StandardCharsets.UTF_8);
            Menu m = Menu.parse(json);   // only keep a file that reads as a menu
            File tmp = new File(c.getFilesDir(), "menu.json.tmp");
            try (FileOutputStream out = new FileOutputStream(tmp)) { out.write(data); }
            if (!tmp.renameTo(cacheFile(c))) { cacheFile(c).delete(); tmp.renameTo(cacheFile(c)); }
            return m;
        } catch (Exception e) {
            return null;
        } finally {
            if (con != null) con.disconnect();
        }
    }

    static byte[] readAll(InputStream in) throws java.io.IOException {
        try (InputStream s = in) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            int n;
            while ((n = s.read(buf)) > 0) {
                out.write(buf, 0, n);
                if (out.size() > 5_000_000) throw new java.io.IOException("too big");
            }
            return out.toByteArray();
        }
    }

    // ---------- What a widget shows ----------

    /** The day picked and each meal, worded the same way as the iPhone widgets. */
    static final class Shown {
        String title, date, note;
        boolean ok;
        Menu.Serving lunch, breakfast;
        LocalDate day;

        Shown(Menu menu, ZonedDateTime now) {
            if (menu == null) {
                title = "Hawks Lunch"; date = ""; ok = false; day = now.toLocalDate();
                note = "Tap to open Hawks Lunch and load the menu";
                return;
            }
            Menu.Pick p = menu.pick(now);
            day = p.day;
            ok = p.ok;
            title = ok && ("Today".equals(p.label) || "Tomorrow".equals(p.label)) ? p.label : "Next school day";
            date = Menu.shortLabel(p.day);
            note = ok ? null : Menu.MON_LONG[p.day.getMonthValue() - 1] + " menu not posted yet";
            lunch = ok ? menu.serving(Menu.Meal.LUNCH, p.day) : null;
            breakfast = ok ? menu.serving(Menu.Meal.BREAKFAST, p.day) : null;
        }
    }

    static String upper(String s) { return s.toUpperCase(Locale.US); }

    static void setText(RemoteViews v, int id, String text) {
        v.setTextViewText(id, text == null ? "" : text);
        v.setViewVisibility(id, text == null || text.isEmpty() ? View.GONE : View.VISIBLE);
    }

    // ---------- The three sizes ----------

    /** Thin (2x1): just the lunch main for the day shown. */
    public static class LunchWidget extends MenuWidget {
        @Override
        RemoteViews render(Context c, Menu menu, ZonedDateTime now) {
            RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_lunch);
            Shown s = new Shown(menu, now);
            // Short enough for two cells: "TODAY · MON 7", or the date alone for a later school day.
            String day = Menu.DOW[Menu.weekday(s.day)].substring(0, 3) + " " + s.day.getDayOfMonth();
            String head = menu == null ? s.title
                    : ("Today".equals(s.title) || "Tomorrow".equals(s.title)) ? s.title + " · " + day : s.date;
            v.setTextViewText(R.id.title, upper(head));
            v.setTextViewText(R.id.main, s.ok ? Menu.text(s.lunch)[0] : s.note);
            return v;
        }
    }

    /** Small: the lunch for the day shown. */
    public static class TodayWidget extends MenuWidget {
        @Override
        RemoteViews render(Context c, Menu menu, ZonedDateTime now) {
            RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_today);
            Shown s = new Shown(menu, now);
            v.setTextViewText(R.id.title, upper(s.title));
            if (s.ok) {
                String[] t = Menu.text(s.lunch);
                setText(v, R.id.main, t[0]);
                setText(v, R.id.sides, t[1]);
            } else {
                setText(v, R.id.main, s.note);
                setText(v, R.id.sides, "");
            }
            setText(v, R.id.date, s.date);
            return v;
        }
    }

    /** Medium: breakfast and lunch side by side. */
    public static class DayWidget extends MenuWidget {
        @Override
        RemoteViews render(Context c, Menu menu, ZonedDateTime now) {
            RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_day);
            Shown s = new Shown(menu, now);
            v.setTextViewText(R.id.title, upper(s.title));
            setText(v, R.id.date, s.date);
            v.setViewVisibility(R.id.meals, s.ok ? View.VISIBLE : View.GONE);
            setText(v, R.id.note, s.ok ? "" : s.note);
            if (s.ok) {
                String[] b = Menu.text(s.breakfast), l = Menu.text(s.lunch);
                setText(v, R.id.b_main, b[0]);
                setText(v, R.id.b_sides, b[1]);
                setText(v, R.id.l_main, l[0]);
                setText(v, R.id.l_sides, l[1]);
            }
            return v;
        }
    }

    /** Large: each school day of the week, with the day shown on top highlighted. */
    public static class WeekWidget extends MenuWidget {
        static final int[] BADGE = {R.id.r0_badge, R.id.r1_badge, R.id.r2_badge, R.id.r3_badge, R.id.r4_badge};
        static final int[] DOW = {R.id.r0_dow, R.id.r1_dow, R.id.r2_dow, R.id.r3_dow, R.id.r4_dow};
        static final int[] NUM = {R.id.r0_num, R.id.r1_num, R.id.r2_num, R.id.r3_num, R.id.r4_num};
        static final int[] MAIN = {R.id.r0_main, R.id.r1_main, R.id.r2_main, R.id.r3_main, R.id.r4_main};
        static final int[] SUB = {R.id.r0_sub, R.id.r1_sub, R.id.r2_sub, R.id.r3_sub, R.id.r4_sub};

        @Override
        RemoteViews render(Context c, Menu menu, ZonedDateTime now) {
            RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_week);
            Shown s = new Shown(menu, now);
            setText(v, R.id.date, s.ok ? s.title + " · " + s.date : s.date);
            v.setViewVisibility(R.id.rows, menu != null ? View.VISIBLE : View.GONE);
            setText(v, R.id.note, menu != null ? "" : s.note);
            if (menu == null) return v;
            LocalDate mon = Menu.monday(s.day);
            for (int i = 0; i < 5; i++) {
                LocalDate d = mon.plusDays(i);
                boolean hl = s.ok && d.equals(s.day);
                v.setTextViewText(DOW[i], upper(Menu.DOW[Menu.weekday(d)].substring(0, 3)));
                v.setTextViewText(NUM[i], String.valueOf(d.getDayOfMonth()));
                v.setTextColor(DOW[i], hl ? Color.BLACK : WHITE);
                v.setTextColor(NUM[i], hl ? Color.BLACK : WHITE);
                v.setInt(BADGE[i], "setBackgroundResource", hl ? R.drawable.widget_badge_on : R.drawable.widget_badge);
                if (menu.isSchoolDay(d)) {
                    String[] l = Menu.text(menu.serving(Menu.Meal.LUNCH, d));
                    String[] b = Menu.text(menu.serving(Menu.Meal.BREAKFAST, d));
                    v.setTextViewText(MAIN[i], l[0]);
                    v.setTextColor(MAIN[i], WHITE);
                    setText(v, SUB[i], (l[1].isEmpty() ? "" : l[1] + "  ·  ") + "Breakfast: " + b[0]);
                } else {
                    v.setTextViewText(MAIN[i], menu.offDay(d));
                    v.setTextColor(MAIN[i], WHITE_70);
                    setText(v, SUB[i], "");
                }
            }
            return v;
        }
    }
}
