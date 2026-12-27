// A school's menu, read from its menu.json on https://hawkslunch.netlify.app (the same file the website
// and the iPhone app read), and the rules for which day to show. A straight port of
// ios/Shared/Menu.swift (itself a port of web/app.js), so all three always pick the same day.
package app.netlify.hawkslunch.twa.widget;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

public final class Menu {

    // ---------- School calendar (Montana time, wherever the phone is) ----------

    public static final ZoneId TZ = ZoneId.of("America/Denver");
    /** After 2 PM, the next school day is shown. */
    public static final int SWITCH_HOUR = 14;

    static final String[] DOW = {"Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"};
    static final String[] MON = {"Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"};
    static final String NOT_POSTED = "Menu not posted yet";

    public static ZonedDateTime now() { return ZonedDateTime.now(TZ); }
    static String key(LocalDate d) { return d.toString(); }                       // 2026-12-08
    /** 0 = Sunday ... 6 = Saturday (like JavaScript's getDay). */
    static int weekday(LocalDate d) { return d.getDayOfWeek().getValue() % 7; }
    static boolean isWeekend(LocalDate d) {
        DayOfWeek w = d.getDayOfWeek();
        return w == DayOfWeek.SATURDAY || w == DayOfWeek.SUNDAY;
    }
    static LocalDate monday(LocalDate d) { return d.minusDays((weekday(d) + 6) % 7); }
    /** "Tuesday, Dec 8" */
    static String longLabel(LocalDate d) { return DOW[weekday(d)] + ", " + MON[d.getMonthValue() - 1] + " " + d.getDayOfMonth(); }
    /** "Tue, Dec 8" */
    static String shortLabel(LocalDate d) { return DOW[weekday(d)].substring(0, 3) + ", " + MON[d.getMonthValue() - 1] + " " + d.getDayOfMonth(); }

    // ---------- What's served for one meal on one day ----------

    public static final class Serving {
        static final int ITEMS = 0, OFF = 1, PICTURE = 2, UNREADABLE = 3;
        final int kind;
        final List<String> items;   // ITEMS
        final String text;          // OFF
        final boolean note;         // PICTURE: the school's note, not food

        private Serving(int kind, List<String> items, String text, boolean note) {
            this.kind = kind; this.items = items; this.text = text; this.note = note;
        }
        static Serving items(List<String> i) { return new Serving(ITEMS, i, null, false); }
        static Serving off(String t) { return new Serving(OFF, Collections.<String>emptyList(), t, false); }
        static Serving picture(boolean note) { return new Serving(PICTURE, Collections.<String>emptyList(), null, note); }
        static Serving unreadable() { return new Serving(UNREADABLE, Collections.<String>emptyList(), null, false); }

        /** Real food (words, or a picture that isn't just a note). */
        boolean isReal() { return kind == ITEMS || (kind == PICTURE && !note); }
        String offText() { return kind == OFF ? text : null; }
        String main() { return kind == ITEMS && !items.isEmpty() ? items.get(0) : null; }
    }

    static final class Monthly {
        final Map<String, Boolean> monthsOK = new HashMap<>();
        final Map<String, Serving> days = new HashMap<>();
        final Set<String> noLunch = new HashSet<>();
    }

    static final class Rotation {
        final Set<Integer> months; final List<List<String>> days;
        Rotation(Set<Integer> months, List<List<String>> days) { this.months = months; this.days = days; }
    }

    /** Lunch days typed into the site's code: a list, or null for "No school". */
    final Map<String, List<String>> typed = new HashMap<>();
    final Monthly lunch = new Monthly();
    final Monthly breakfast = new Monthly();
    final List<Rotation> brk = new ArrayList<>();
    final List<String> brkAlways = new ArrayList<>();
    final Map<String, Serving> brkDays = new HashMap<>();   // breaks typed day by day

    public enum Meal { BREAKFAST, BREAK, LUNCH }

    // ---------- Parsing (strict: anything odd is dropped, never shown) ----------

    private static final Pattern DATE_KEY = Pattern.compile("^\\d{4}-\\d\\d-\\d\\d$");

    public static Menu parse(String json) throws JSONException {
        JSONObject root = new JSONObject(json);
        Menu m = new Menu();
        monthly(root, m.lunch);
        JSONObject b = root.optJSONObject("breakfast");
        if (b != null) monthly(b, m.breakfast);
        JSONObject t = root.optJSONObject("typed");
        if (t != null) {
            for (Iterator<String> it = t.keys(); it.hasNext(); ) {
                String k = it.next();
                if (!DATE_KEY.matcher(k).matches()) continue;
                if (t.isNull(k)) m.typed.put(k, null);
                else { List<String> list = strings(t.opt(k)); if (list != null) m.typed.put(k, list); }
            }
        }
        JSONObject br = root.optJSONObject("break");
        JSONObject brDays = br == null ? null : br.optJSONObject("days");
        if (brDays != null) {
            for (Iterator<String> it = brDays.keys(); it.hasNext(); ) {
                String k = it.next();
                JSONObject d = brDays.optJSONObject(k);
                List<String> list = d == null ? null : strings(d.opt("items"));
                if (DATE_KEY.matcher(k).matches() && list != null && !list.isEmpty()) m.brkDays.put(k, Serving.items(list));
            }
        }
        JSONArray menus = br == null ? null : br.optJSONArray("menus");
        if (menus != null) {
            for (int i = 0; i < menus.length(); i++) {
                JSONObject r = menus.optJSONObject(i);
                if (r == null) continue;
                JSONArray months = r.optJSONArray("months"), days = r.optJSONArray("days");
                if (months == null || days == null) continue;
                Set<Integer> ms = new HashSet<>();
                for (int j = 0; j < months.length(); j++) ms.add(months.optInt(j));
                List<List<String>> ds = new ArrayList<>();
                for (int j = 0; j < days.length(); j++) { List<String> d = strings(days.opt(j)); if (d != null) ds.add(d); }
                if (ds.size() == 5) m.brk.add(new Rotation(ms, ds));
            }
            if (!m.brk.isEmpty()) { List<String> a = strings(br.opt("always")); if (a != null) m.brkAlways.addAll(a); }
        }
        return m;
    }

    private static void monthly(JSONObject o, Monthly mm) {
        JSONObject months = o.optJSONObject("months");
        if (months != null) {
            for (Iterator<String> it = months.keys(); it.hasNext(); ) {
                String k = it.next();
                JSONObject mo = months.optJSONObject(k);
                if (mo != null) mm.monthsOK.put(k, mo.optBoolean("ok", true));
            }
        }
        JSONObject days = o.optJSONObject("days");
        if (days != null) {
            for (Iterator<String> it = days.keys(); it.hasNext(); ) {
                String k = it.next();
                JSONObject d = days.optJSONObject(k);
                if (!DATE_KEY.matcher(k).matches() || d == null) continue;
                List<String> list = strings(d.opt("items"));
                String off = text(d.opt("off"), 160);
                if (list != null && !list.isEmpty()) mm.days.put(k, Serving.items(list));
                else if (off != null) mm.days.put(k, Serving.off(off));
                else if (d.opt("img") instanceof String && d.opt("w") instanceof Number && d.opt("h") instanceof Number)
                    mm.days.put(k, Serving.picture(d.optBoolean("note", false)));
            }
        }
        JSONArray nl = o.optJSONArray("noLunch");
        if (nl != null) for (int i = 0; i < nl.length(); i++) {
            String k = nl.optString(i, "");
            if (DATE_KEY.matcher(k).matches()) mm.noLunch.add(k);
        }
    }

    /** Plain text only: short, no control or markup characters. */
    static String text(Object v, int max) {
        if (!(v instanceof String)) return null;
        String t = ((String) v).trim();
        if (t.isEmpty() || t.length() > max) return null;
        for (int i = 0; i < t.length(); i++) {
            char c = t.charAt(i);
            if (Character.isISOControl(c) || c == '<' || c == '>') return null;
        }
        return t;
    }

    private static List<String> strings(Object v) {
        if (!(v instanceof JSONArray)) return null;
        JSONArray a = (JSONArray) v;
        List<String> out = new ArrayList<>();
        for (int i = 0; i < a.length(); i++) { String s = text(a.opt(i), 160); if (s == null) return null; out.add(s); }
        return out;
    }

    // ---------- What's served ----------

    private static Serving fromMonthly(Monthly meal, String k) {
        Serving d = meal.days.get(k);
        if (d != null) return d;
        if (meal.noLunch.contains(k)) return Serving.off("Nothing listed");
        Boolean ok = meal.monthsOK.get(k.substring(0, 7));
        if (ok != null && !ok) return Serving.unreadable();
        return null;
    }

    /** One meal on a day; null if that month's menu isn't posted yet (or no break menu that day). */
    public Serving serving(Meal id, LocalDate d) {
        String k = key(d);
        switch (id) {
            case LUNCH:
                if (typed.containsKey(k)) { List<String> t = typed.get(k); return t == null ? Serving.off("No school") : Serving.items(t); }
                return fromMonthly(lunch, k);
            case BREAKFAST:
                return fromMonthly(breakfast, k);
            default:
                // Breakfast @ Break: day by day, or the same menu every week of a month; on school days only.
                if (brkDays.containsKey(k)) return isSchoolDay(d) ? brkDays.get(k) : null;
                if (brk.isEmpty() || isWeekend(d) || !isSchoolDay(d)) return null;
                for (Rotation r : brk) if (r.months.contains(d.getMonthValue())) {
                    List<String> all = new ArrayList<>(r.days.get(weekday(d) - 1));
                    all.addAll(brkAlways);
                    return Serving.items(all);
                }
                return null;
        }
    }

    public boolean isSchoolDay(LocalDate d) {
        if (isWeekend(d)) return false;
        Serving l = serving(Meal.LUNCH, d), b = serving(Meal.BREAKFAST, d);
        return (l != null && l.isReal()) || (b != null && b.isReal());
    }

    public static final class Pick {
        public final LocalDate day; public final boolean ok; public final String label;
        Pick(LocalDate day, boolean ok, String label) { this.day = day; this.ok = ok; this.label = label; }
    }

    /** Today until 2 PM, then the next school day. Skips days off; stops where the menus run out. */
    public Pick pick(ZonedDateTime now) {
        LocalDate today = now.toLocalDate();
        LocalDate day = now.getHour() >= SWITCH_HOUR ? today.plusDays(1) : today;
        for (int i = 0; i < 21; i++) {
            if (!isWeekend(day)) {
                if (serving(Meal.LUNCH, day) == null && serving(Meal.BREAKFAST, day) == null) break;
                if (isSchoolDay(day)) return new Pick(day, true, label(day, today));
            }
            day = day.plusDays(1);
        }
        return new Pick(day, false, null);
    }

    static String label(LocalDate day, LocalDate today) {
        long n = ChronoUnit.DAYS.between(today, day);
        return n == 0 ? "Today" : n == 1 ? "Tomorrow" : longLabel(day);
    }

    /** A day off: one line instead of empty meals. */
    public String offDay(LocalDate d) {
        Serving l = serving(Meal.LUNCH, d), b = serving(Meal.BREAKFAST, d);
        String off = l != null && l.offText() != null ? l.offText() : b != null ? b.offText() : null;
        if (off != null && !off.equals("Nothing listed")) return off;
        if ((l != null && l.kind == Serving.PICTURE && l.note) || (b != null && b.kind == Serving.PICTURE && b.note))
            return "See the school's note in the app";
        if (l == null && b == null) return NOT_POSTED;
        return "No meals listed";
    }

    /** What a widget line says for one meal: the main dish, and the sides joined with " · ". */
    public static String[] text(Serving s) {
        if (s == null) return new String[]{NOT_POSTED, ""};
        switch (s.kind) {
            case Serving.ITEMS: {
                StringBuilder sides = new StringBuilder();
                for (int i = 1; i < s.items.size(); i++) { if (i > 1) sides.append(" · "); sides.append(s.items.get(i)); }
                return new String[]{s.items.get(0), sides.toString()};
            }
            case Serving.OFF: return new String[]{s.text, ""};
            case Serving.PICTURE: return new String[]{"See the menu in the app", ""};
            default: return new String[]{"See the school's menu", ""};
        }
    }
}
