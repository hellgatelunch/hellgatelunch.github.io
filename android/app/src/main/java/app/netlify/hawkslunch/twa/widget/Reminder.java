// The evening reminder: 7:30 PM Montana time on school nights, with tomorrow's lunch. The phone does it by itself: an alarm
// wakes the app, it reads the menu and shows the message. Nothing is sent to us, so there is nothing to sign up for.
// The words are the website's (menu/reminder.mjs, for iPhone home screen icons and browsers): test/reminder-cases.json keeps them the same.
package app.netlify.hawkslunch.twa.widget;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

import java.io.File;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZonedDateTime;
import java.util.ArrayList;
import java.util.List;

import app.netlify.hawkslunch.twa.R;

public class Reminder extends BroadcastReceiver {
    private static final String DUE = "app.netlify.hawkslunch.twa.REMIND", CHANNEL = "reminder";
    static final LocalTime AT = LocalTime.of(19, 30);
    /** A phone that was off at 7:30 still gets it this evening, but not in the middle of the night. */
    static final LocalTime TOO_LATE = LocalTime.of(22, 30);
    private static final int MOST = 3;

    private static SharedPreferences prefs(Context c) { return c.getSharedPreferences("reminder", Context.MODE_PRIVATE); }

    public static boolean isOn(Context c) { return prefs(c).getBoolean("on", false); }

    /** Whether the phone lets this app show notifications. */
    public static boolean allowed(Context c) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm == null || !nm.areNotificationsEnabled()) return false;
        if (Build.VERSION.SDK_INT < 26) return true;
        NotificationChannel ch = nm.getNotificationChannel(CHANNEL);
        return ch == null || ch.getImportance() != NotificationManager.IMPORTANCE_NONE;
    }

    /** Whether the phone's own "Allow notifications?" was ever shown. */
    public static boolean wasAsked(Context c) { return prefs(c).getBoolean("asked", false); }
    public static void askedOnce(Context c) { prefs(c).edit().putBoolean("asked", true).apply(); }

    /** Which schools it's about: the family's own, as the page has them. */
    public static void schools(Context c, List<String> ids) {
        List<String> ok = new ArrayList<>();
        for (String id : ids) if (School.ID.matcher(id).matches() && !ok.contains(id) && ok.size() < MOST) ok.add(id);
        if (!ok.isEmpty()) prefs(c).edit().putString("schools", String.join(",", ok)).apply();
    }

    public static void on(Context c) {
        boolean before = isOn(c);
        prefs(c).edit().putBoolean("on", true).apply();
        schedule(c);
        if (!before) show(c, null, "Evening reminder is on", "You'll get tomorrow's lunch at 7:30 PM on school nights.");
    }

    public static void off(Context c) {
        prefs(c).edit().putBoolean("on", false).apply();
        AlarmManager am = c.getSystemService(AlarmManager.class);
        if (am != null) am.cancel(alarm(c));
    }

    /** Sets the alarm again if the reminder is on: phones forget alarms when they restart. */
    public static void keepGoing(Context c) { if (isOn(c)) schedule(c); }

    private static PendingIntent alarm(Context c) {
        return PendingIntent.getBroadcast(c, 2, new Intent(c, Reminder.class).setAction(DUE), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    static ZonedDateTime next(ZonedDateTime now) {
        ZonedDateTime today = now.toLocalDate().atTime(AT).atZone(Menu.TZ);
        return now.isBefore(today) ? today : now.toLocalDate().plusDays(1).atTime(AT).atZone(Menu.TZ);
    }

    private static void schedule(Context c) {
        AlarmManager am = c.getSystemService(AlarmManager.class);
        if (am != null) am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next(Menu.now()).toInstant().toEpochMilli(), alarm(c));
    }

    @Override
    public void onReceive(Context context, Intent i) {
        final Context c = context.getApplicationContext();
        if (!isOn(c)) return;
        schedule(c); // the next evening's
        if (!DUE.equals(i.getAction())) return;
        final PendingResult done = goAsync();
        new Thread(() -> {
            try { remind(c, Menu.now()); } finally { done.finish(); }
        }).start();
    }

    static void remind(Context c, ZonedDateTime now) {
        if (now.toLocalTime().isBefore(AT) || now.toLocalTime().isAfter(TOO_LATE)) return;
        List<School> list = null;
        if (MenuWidget.stale(new File(c.getFilesDir(), MenuWidget.SCHOOLS))) list = MenuWidget.downloadSchools(c);
        if (list == null) list = MenuWidget.cachedSchools(c);
        if (list == null) list = School.BUILT_IN;
        List<School> mine = new ArrayList<>();
        for (String id : prefs(c).getString("schools", School.FIRST).split(",")) { School s = School.find(list, id); if (s != null) mine.add(s); }
        for (School s : mine) {
            if (MenuWidget.stale(new File(c.getFilesDir(), s.menuFile()))) MenuWidget.downloadMenu(c, s); // no connection: the last menu it has
            String[] m = message(MenuWidget.cached(c, s), now.toLocalDate(), mine.size() > 1 ? s.name : "");
            if (m != null) show(c, mine.size() > 1 ? s : null, m[0], m[1]);
        }
    }

    /** What the reminder says on an evening (its title and its line below), or null when tomorrow isn't a school day. */
    static String[] message(Menu menu, LocalDate today, String name) {
        LocalDate d = today.plusDays(1);
        if (menu == null || Menu.isWeekend(d)) return null;
        Menu.Serving l = menu.serving(Menu.Meal.LUNCH, d), b = menu.serving(Menu.Meal.BREAKFAST, d);
        boolean lunch = l != null && l.isReal(), breakfast = b != null && b.isReal();
        if (!lunch && !breakfast) return null;
        String when = name.isEmpty() ? "Tomorrow" : name + ", tomorrow";
        String title = !lunch ? when + " (" + Menu.DOW[Menu.weekday(d)] + ")" : l.main() == null ? when + ": see the lunch menu" : when + ": " + l.main();
        List<String> parts = new ArrayList<>();
        if (breakfast) parts.add(b.main() == null ? "Breakfast: see the menu" : "Breakfast: " + b.main());
        if (lunch) parts.add("Tap to pick School or Home");
        return new String[]{cut(title, 80), cut(String.join(" · ", parts), 120)};
    }

    private static String cut(String s, int most) { return s.length() > most ? s.substring(0, most) : s; }

    /** s: the school a tap opens, when the family has more than one. A new message for a school takes the old one's place. */
    private static void show(Context c, School s, String title, String line) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm == null || !allowed(c)) return;
        Notification.Builder n;
        if (Build.VERSION.SDK_INT >= 26) {
            nm.createNotificationChannel(new NotificationChannel(CHANNEL, c.getString(R.string.reminder_channel), NotificationManager.IMPORTANCE_DEFAULT));
            n = new Notification.Builder(c, CHANNEL);
        } else n = new Notification.Builder(c);
        n.setSmallIcon(R.drawable.ic_notification_icon).setContentTitle(title).setContentText(line)
                .setStyle(new Notification.BigTextStyle().bigText(line)).setAutoCancel(true)
                .setContentIntent(MenuWidget.openApp(c, s));
        nm.notify("tomorrow-" + (s == null ? "" : s.id), 1, n.build());
    }
}
