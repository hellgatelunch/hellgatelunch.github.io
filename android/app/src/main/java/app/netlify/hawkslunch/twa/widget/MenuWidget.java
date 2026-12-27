// The home-screen widgets: thin and small (lunch), medium (breakfast and lunch) and large (the week).
// Like the iPhone widgets, they show the same day the app shows on top: today until 2 PM, then the
// next school day. The widget downloads the school list and its school's menu itself and keeps copies, so it
// works offline. Each widget has its own school (PickSchoolActivity), and wears that school's colors.
package app.netlify.hawkslunch.twa.widget;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.net.Uri;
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
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

import app.netlify.hawkslunch.twa.LauncherActivity;
import app.netlify.hawkslunch.twa.R;

public abstract class MenuWidget extends AppWidgetProvider {

    /** Redraw at the moments the day shown changes (2 PM and midnight in Montana). */
    static final String ACTION_TICK = "app.netlify.hawkslunch.twa.WIDGET_TICK";
    /** Download a new menu at most this often (each widget size asks on its own schedule). */
    static final long FRESH_MS = 30 * 60 * 1000L;

    static final int WHITE = Color.WHITE;
    static final int WHITE_70 = 0xB3FFFFFF;

    /** Draws this widget size for a school's menu (null = no menu downloaded yet). */
    abstract RemoteViews render(Context c, Look look, Menu menu, ZonedDateTime now);

    /** The school a widget shows, and whether to say which one it is (when there's more than one). */
    static final class Look {
        final School school; final boolean several; final String app;
        boolean none;      // no school is in the app right now
        Look(School school, boolean several, String app) { this.school = school; this.several = several; this.app = app; }
    }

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

    @Override
    public void onDeleted(Context c, int[] ids) {
        SharedPreferences.Editor e = prefs(c).edit();
        for (int id : ids) e.remove("school-" + id);
        e.apply();
    }

    /** Draws every widget from what's saved, downloads what's stale (now: everything), and draws again. One at a time: each size asks. */
    static void refreshAll(Context c) { refreshAll(c, false); }
    static synchronized void refreshAll(Context c, boolean now) {
        keepOldWidgets(c);
        List<School> schools = cachedSchools(c);
        drawAll(c, schools);
        boolean online = true, news = false, missing = false;
        if (now || stale(new File(c.getFilesDir(), SCHOOLS))) {
            List<School> fresh = downloadSchools(c);
            if (fresh != null) { schools = fresh; news = true; } else online = false;
        }
        Set<String> shown = new HashSet<>();
        for (int[] ids : widgets(c).values()) for (int id : ids) {
            School s = schoolOf(c, id, schools);
            if (s == null || !shown.add(s.id)) continue;
            if (online && (now || stale(new File(c.getFilesDir(), s.menuFile()))) && downloadMenu(c, s)) news = true;
            if (cached(c, s) == null) missing = true;
        }
        if (news) drawAll(c, schools);
        // Phones often block downloads for apps in the background (battery saver, data saver). With no
        // menu at all, try again soon instead of waiting for the next 2 PM or midnight.
        scheduleNextTick(c, missing);
    }

    private static boolean stale(File f) { return !f.exists() || System.currentTimeMillis() - f.lastModified() > FRESH_MS; }

    /** Called when the app opens: it's on screen, so the download is allowed, and the widgets get what the app gets. Covers "Tap to open". */
    public static void refreshFromApp(Context context) {
        final Context c = context.getApplicationContext();
        if (AppWidgetManager.getInstance(c) == null) return;
        new Thread(() -> {
            try { refreshAll(c, true); } catch (Exception ignored) { }
        }).start();
    }

    /** The widgets on this phone's home screens, by size. */
    private static Map<MenuWidget, int[]> widgets(Context c) {
        AppWidgetManager mgr = AppWidgetManager.getInstance(c);
        Map<MenuWidget, int[]> out = new LinkedHashMap<>();
        for (MenuWidget w : new MenuWidget[]{new LunchWidget(), new TodayWidget(), new DayWidget(), new WeekWidget()})
            out.put(w, mgr.getAppWidgetIds(new ComponentName(c, w.getClass())));
        return out;
    }

    /** schools: the last list downloaded, or null if there never was one. */
    static void drawAll(Context c, List<School> schools) {
        AppWidgetManager mgr = AppWidgetManager.getInstance(c);
        ZonedDateTime now = Menu.now();
        boolean several = schools != null && schools.size() > 1, none = schools != null && schools.isEmpty();
        Map<String, Menu> menus = new HashMap<>();
        for (Map.Entry<MenuWidget, int[]> e : widgets(c).entrySet()) for (int id : e.getValue()) {
            School s = schoolOf(c, id, schools);
            if (s != null && !menus.containsKey(s.id)) menus.put(s.id, cached(c, s));
            Look look = new Look(s, several, c.getString(R.string.appName));
            look.none = none;
            RemoteViews v = e.getKey().render(c, look, s == null ? null : menus.get(s.id), now);
            v.setInt(R.id.card, "setColorFilter", (s == null ? School.HELLGATE : s).main);
            v.setOnClickPendingIntent(R.id.widget_root, s == null && !none ? pickSchool(c, id) : openApp(c, several ? s : null));
            mgr.updateAppWidget(id, v);
        }
    }

    /** Opens the app, on the widget's own school when there are several. */
    static PendingIntent openApp(Context c, School s) {
        Intent i = new Intent(c, LauncherActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        if (s != null) i.setData(Uri.parse(School.SITE + "?school=" + s.id));
        return PendingIntent.getActivity(c, 0, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private static PendingIntent pickSchool(Context c, int widget) {
        Intent i = new Intent(c, PickSchoolActivity.class).setAction(AppWidgetManager.ACTION_APPWIDGET_CONFIGURE)
                .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widget).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(c, widget, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    // ---------- Each widget's school ----------

    private static SharedPreferences prefs(Context c) { return c.getSharedPreferences("widgets", Context.MODE_PRIVATE); }

    static String chosen(Context c, int widget) { return prefs(c).getString("school-" + widget, null); }

    static void choose(Context c, int widget, String school) { prefs(c).edit().putString("school-" + widget, school).apply(); }

    /** The school picked for a widget. With only one school there's nothing to pick, and the widget keeps that one. Null: not picked yet, or not in the app any more. */
    private static School schoolOf(Context c, int widget, List<School> schools) {
        String id = chosen(c, widget);
        if (schools == null) return School.HELLGATE.id.equals(id) || id == null ? School.HELLGATE : null;
        if (id == null && schools.size() == 1) choose(c, widget, id = schools.get(0).id);
        return id == null ? null : School.find(schools, id);
    }

    /** Widgets from before there were several schools go on showing Hellgate. */
    private static void keepOldWidgets(Context c) {
        if (prefs(c).contains("v")) return;
        if (new File(c.getFilesDir(), School.HELLGATE.menuFile()).exists() && !new File(c.getFilesDir(), SCHOOLS).exists())
            for (int[] ids : widgets(c).values()) for (int id : ids) if (chosen(c, id) == null) choose(c, id, School.FIRST);
        prefs(c).edit().putInt("v", 1).apply();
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

    // ---------- The files: the list of schools, and each school's menu ----------

    static final String SCHOOLS = "schools.json";

    static List<School> cachedSchools(Context c) {
        try { return School.parse(read(c, SCHOOLS)); } catch (Exception e) { return null; }
    }

    static List<School> downloadSchools(Context c) {
        try {
            byte[] data = get(School.SITE + "data/schools.json");
            List<School> list = School.parse(new String(data, StandardCharsets.UTF_8));
            keep(c, SCHOOLS, data);
            return list;
        } catch (Exception e) { return null; }
    }

    static Menu cached(Context c, School s) {
        try { return Menu.parse(read(c, s.menuFile())); } catch (Exception e) { return null; }
    }

    static boolean downloadMenu(Context c, School s) {
        try {
            byte[] data = get(s.menuUrl());
            Menu.parse(new String(data, StandardCharsets.UTF_8));   // only keep a file that reads as a menu
            keep(c, s.menuFile(), data);
            return true;
        } catch (Exception e) { return false; }
    }

    private static String read(Context c, String name) throws java.io.IOException {
        return new String(readAll(new java.io.FileInputStream(new File(c.getFilesDir(), name))), StandardCharsets.UTF_8);
    }

    private static void keep(Context c, String name, byte[] data) throws java.io.IOException {
        File to = new File(c.getFilesDir(), name), tmp = File.createTempFile(name, ".tmp", c.getFilesDir());
        try (FileOutputStream out = new FileOutputStream(tmp)) { out.write(data); }
        if (!tmp.renameTo(to)) { to.delete(); if (!tmp.renameTo(to)) tmp.delete(); }
    }

    private static byte[] get(String url) throws java.io.IOException {
        HttpURLConnection con = (HttpURLConnection) new URL(url).openConnection();
        try {
            con.setConnectTimeout(8000);
            con.setReadTimeout(8000);
            con.setRequestProperty("Accept", "application/json");
            if (con.getResponseCode() != 200) throw new java.io.IOException("status " + con.getResponseCode());
            return readAll(con.getInputStream());
        } finally {
            con.disconnect();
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

        Shown(Look look, Menu menu, ZonedDateTime now) {
            if (menu == null) {
                title = look.app; date = ""; ok = false; day = now.toLocalDate();
                note = look.none ? "No menus right now" : look.school == null ? "Tap to pick a school" : "Tap to open the app and load the menu";
                return;
            }
            Menu.Pick p = menu.pick(now);
            day = p.day;
            ok = p.ok;
            title = ok && ("Today".equals(p.label) || "Tomorrow".equals(p.label)) ? p.label : "Next school day";
            date = Menu.shortLabel(p.day);
            note = ok ? null : Menu.NOT_POSTED;
            lunch = ok ? menu.serving(Menu.Meal.LUNCH, p.day) : null;
            breakfast = ok ? menu.serving(Menu.Meal.BREAKFAST, p.day) : null;
        }
    }

    /** The one meal the small sizes show: lunch, or breakfast at a school that serves no lunch. */
    static String[] first(Look look, Shown s) { return Menu.text(look.school.lunch ? s.lunch : s.breakfast); }

    /** Colors a picture or word in the school's highlight color. */
    static void paint(RemoteViews v, Look look, int[] words, int[] pictures) {
        int high = (look.school == null ? School.HELLGATE : look.school).high;
        for (int id : words) v.setTextColor(id, high);
        for (int id : pictures) v.setInt(id, "setColorFilter", high);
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
        RemoteViews render(Context c, Look look, Menu menu, ZonedDateTime now) {
            RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_lunch);
            Shown s = new Shown(look, menu, now);
            // Short enough for two cells: "TODAY · MON 7", or the date alone for a later school day.
            String day = Menu.DOW[Menu.weekday(s.day)].substring(0, 3) + " " + s.day.getDayOfMonth();
            String head = menu == null ? s.title
                    : ("Today".equals(s.title) || "Tomorrow".equals(s.title)) ? s.title + " · " + day : s.date;
            if (look.several && menu != null) head = (s.ok ? s.title.equals("Next school day") ? day : s.title : s.date) + " · " + look.school.name;
            v.setTextViewText(R.id.title, upper(head));
            v.setTextViewText(R.id.main, s.ok ? first(look, s)[0] : s.note);
            paint(v, look, new int[]{R.id.title}, new int[]{R.id.icon});
            return v;
        }
    }

    /** Small: the lunch for the day shown. */
    public static class TodayWidget extends MenuWidget {
        @Override
        RemoteViews render(Context c, Look look, Menu menu, ZonedDateTime now) {
            RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_today);
            Shown s = new Shown(look, menu, now);
            v.setTextViewText(R.id.title, upper(s.title));
            if (s.ok) {
                String[] t = first(look, s);
                setText(v, R.id.main, t[0]);
                setText(v, R.id.sides, t[1]);
            } else {
                setText(v, R.id.main, s.note);
                setText(v, R.id.sides, "");
            }
            setText(v, R.id.school, look.several && look.school != null ? look.school.name : "");
            setText(v, R.id.date, s.date);
            paint(v, look, new int[]{R.id.title}, new int[]{R.id.icon});
            return v;
        }
    }

    /** Medium: breakfast and lunch side by side. */
    public static class DayWidget extends MenuWidget {
        @Override
        RemoteViews render(Context c, Look look, Menu menu, ZonedDateTime now) {
            RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_day);
            Shown s = new Shown(look, menu, now);
            v.setTextViewText(R.id.title, upper(s.title));
            setText(v, R.id.date, look.several && look.school != null ? s.date + (s.date.isEmpty() ? "" : " · ") + look.school.name : s.date);
            paint(v, look, new int[]{R.id.title, R.id.b_title}, new int[]{R.id.b_icon});
            v.setViewVisibility(R.id.meals, s.ok ? View.VISIBLE : View.GONE);
            setText(v, R.id.note, s.ok ? "" : s.note);
            if (s.ok) {
                v.setViewVisibility(R.id.b_col, look.school.breakfast ? View.VISIBLE : View.GONE);
                v.setViewVisibility(R.id.l_col, look.school.lunch ? View.VISIBLE : View.GONE);
                v.setViewVisibility(R.id.gap, look.school.breakfast && look.school.lunch ? View.VISIBLE : View.GONE);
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
        static final int[] ON = {R.id.r0_on, R.id.r1_on, R.id.r2_on, R.id.r3_on, R.id.r4_on};
        static final int[] DOW = {R.id.r0_dow, R.id.r1_dow, R.id.r2_dow, R.id.r3_dow, R.id.r4_dow};
        static final int[] NUM = {R.id.r0_num, R.id.r1_num, R.id.r2_num, R.id.r3_num, R.id.r4_num};
        static final int[] MAIN = {R.id.r0_main, R.id.r1_main, R.id.r2_main, R.id.r3_main, R.id.r4_main};
        static final int[] SUB = {R.id.r0_sub, R.id.r1_sub, R.id.r2_sub, R.id.r3_sub, R.id.r4_sub};

        @Override
        RemoteViews render(Context c, Look look, Menu menu, ZonedDateTime now) {
            RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_week);
            Shown s = new Shown(look, menu, now);
            v.setTextViewText(R.id.title, upper(look.several && look.school != null ? look.school.name : look.app));
            paint(v, look, new int[]{R.id.title}, ON);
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
                v.setViewVisibility(ON[i], hl ? View.VISIBLE : View.INVISIBLE);
                if (menu.isSchoolDay(d)) {
                    boolean both = look.school.lunch && look.school.breakfast;
                    String[] b = Menu.text(menu.serving(Menu.Meal.BREAKFAST, d));
                    String[] l = look.school.lunch ? Menu.text(menu.serving(Menu.Meal.LUNCH, d)) : b;
                    v.setTextViewText(MAIN[i], l[0]);
                    v.setTextColor(MAIN[i], WHITE);
                    setText(v, SUB[i], both ? (l[1].isEmpty() ? "" : l[1] + "  ·  ") + "Breakfast: " + b[0] : l[1]);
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
