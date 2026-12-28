// The lunch reminder, at the time the family picked (7:30 PM until they do), Montana time. From 2 PM on it's about tomorrow's
// lunch, on school nights; earlier in the day it's about today's, on school days: the app itself changes days at 2 PM too.
// The phone does it by itself: an alarm wakes the app, it reads the menu and shows the message. Nothing is sent to us.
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
import java.util.Locale;

import app.netlify.hawkslunch.twa.R;

public class Reminder extends BroadcastReceiver {
    private static final String DUE = "app.netlify.hawkslunch.twa.REMIND", CHANNEL = "reminder";
    private static final int MOST = 3;
    /** Times are minutes after midnight. */
    static final int FIRST = 19 * 60 + 30, SWITCH = Menu.SWITCH_HOUR * 60;
    /** A phone that was off at that time still gets it for this long, and never lunch after lunch. */
    private static final int LATE = 3 * 60;
    private static final long MINUTE = 60_000;

    private static SharedPreferences prefs(Context c) { return c.getSharedPreferences("reminder", Context.MODE_PRIVATE); }

    public static boolean isOn(Context c) { return prefs(c).getBoolean("on", false); }

    /** Whether the family ever turned it on or off in this app. */
    static boolean wasSet(Context c) { return prefs(c).contains("on"); }

    /** The old reminder (OldReminder.java) came, and nobody has set this one yet: from now on it's this one, tonight's too. */
    static void takeOver(Context c) {
        if (wasSet(c)) return;
        prefs(c).edit().putBoolean("on", true).putString("done", "").apply();
        c.sendBroadcast(new Intent(c, Reminder.class).setAction(DUE));
    }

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

    /** The time, like "19:30". */
    public static String at(Context c) { int m = minutes(c); return String.format(Locale.US, "%02d:%02d", m / 60, m % 60); }
    private static int minutes(Context c) { return prefs(c).getInt("at", FIRST); }

    public static void at(Context c, String time) {
        if (!time.matches("([01]\\d|2[0-3]):[0-5]\\d")) return;
        int m = Integer.parseInt(time.substring(0, 2)) * 60 + Integer.parseInt(time.substring(3));
        if (m == minutes(c)) return;
        prefs(c).edit().putInt("at", m).apply();
        startToday(c);
        keepGoing(c);
    }

    /** Which schools it's about: the family's own, as the page has them. */
    public static void schools(Context c, List<String> ids) {
        List<String> ok = new ArrayList<>();
        for (String id : ids) if (School.ID.matcher(id).matches() && !ok.contains(id) && ok.size() < MOST) ok.add(id);
        if (!ok.isEmpty()) prefs(c).edit().putString("schools", String.join(",", ok)).apply();
    }

    public static void on(Context c) {
        boolean before = isOn(c);
        prefs(c).edit().putBoolean("on", true).apply();
        if (!before) startToday(c);
        schedule(c);
        if (!before) show(c, null, "Reminder is on", welcome(minutes(c)));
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

    static String welcome(int at) {
        String time = (at / 60 % 12 == 0 ? 12 : at / 60 % 12) + String.format(Locale.US, ":%02d ", at % 60) + (at < 12 * 60 ? "AM" : "PM");
        return at < SWITCH ? "You'll get the day's lunch at " + time + " on school days." : "You'll get tomorrow's lunch at " + time + " on school nights.";
    }

    static ZonedDateTime next(ZonedDateTime now, int at) {
        LocalTime time = LocalTime.of(at / 60, at % 60);
        ZonedDateTime today = now.toLocalDate().atTime(time).atZone(Menu.TZ);
        return now.isBefore(today) ? today : now.toLocalDate().plusDays(1).atTime(time).atZone(Menu.TZ);
    }

    /** Whether it's time: from the time they picked until it would be no use any more. */
    static boolean due(LocalTime now, int at) {
        int m = now.getHour() * 60 + now.getMinute();
        return m >= at && m < Math.min(at + LATE, at < SWITCH ? SWITCH : 24 * 60);
    }

    /**
     * How long to sleep (ms) when the reminder is this far away. Without a permission only alarm clocks get, a phone may ring
     * late by up to three quarters of the wait, though never more than an hour. So the app wakes up early and sets it again,
     * closer each time, never past the time itself: the last alarm is a few minutes late at most.
     */
    static long sleep(long left) {
        if (left <= 10 * MINUTE) return left;
        return left > 140 * MINUTE ? left - 70 * MINUTE : left * 4 / 7;
    }

    private static void schedule(Context c) {
        AlarmManager am = c.getSystemService(AlarmManager.class);
        ZonedDateTime now = Menu.now();
        long left = next(now, minutes(c)).toInstant().toEpochMilli() - now.toInstant().toEpochMilli();
        if (am != null) am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, System.currentTimeMillis() + sleep(left), alarm(c));
    }

    /** Turned on, or another time picked: if that time has passed today, it starts tomorrow. */
    private static void startToday(Context c) {
        ZonedDateTime now = Menu.now();
        prefs(c).edit().putString("done", due(now.toLocalTime(), minutes(c)) ? now.toLocalDate().toString() : "").apply();
    }

    @Override
    public void onReceive(Context context, Intent i) {
        final Context c = context.getApplicationContext();
        if (!isOn(c)) return;
        final ZonedDateTime now = Menu.now();
        final String today = now.toLocalDate().toString();
        boolean time = due(now.toLocalTime(), minutes(c)) && !today.equals(prefs(c).getString("done", ""));
        if (time) prefs(c).edit().putString("done", today).apply();
        schedule(c);
        if (!time) return;
        final PendingResult done = goAsync();
        new Thread(() -> {
            try { remind(c, now); } finally { done.finish(); }
        }).start();
    }

    static void remind(Context c, ZonedDateTime now) {
        boolean today = minutes(c) < SWITCH;
        LocalDate day = today ? now.toLocalDate() : now.toLocalDate().plusDays(1);
        List<School> list = null;
        if (MenuWidget.stale(new File(c.getFilesDir(), MenuWidget.SCHOOLS))) list = MenuWidget.downloadSchools(c);
        if (list == null) list = MenuWidget.cachedSchools(c);
        if (list == null) list = School.BUILT_IN;
        List<School> mine = new ArrayList<>();
        for (String id : prefs(c).getString("schools", School.FIRST).split(",")) { School s = School.find(list, id); if (s != null) mine.add(s); }
        for (School s : mine) {
            if (MenuWidget.stale(new File(c.getFilesDir(), s.menuFile()))) MenuWidget.downloadMenu(c, s); // no connection: the last menu it has
            String[] m = message(MenuWidget.cached(c, s), day, today, mine.size() > 1 ? s.name : "");
            if (m != null) show(c, mine.size() > 1 ? s : null, m[0], m[1]);
        }
    }

    /** What the reminder says about a day (its title and its line below), or null when that isn't a school day. today: it's that day already. */
    static String[] message(Menu menu, LocalDate d, boolean today, String name) {
        if (menu == null || Menu.isWeekend(d)) return null;
        Menu.Serving l = menu.serving(Menu.Meal.LUNCH, d), b = menu.serving(Menu.Meal.BREAKFAST, d);
        boolean lunch = l != null && l.isReal(), breakfast = b != null && b.isReal();
        if (!lunch && !breakfast) return null;
        String when = name.isEmpty() ? (today ? "Today" : "Tomorrow") : name + (today ? ", today" : ", tomorrow");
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
        nm.notify("lunch-" + (s == null ? "" : s.id), 1, n.build());
    }
}
