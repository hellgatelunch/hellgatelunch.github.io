// The schools in the app, read from https://bigskylunch.com/data/schools.json (which that site makes from the
// school menu planner, see menu/planner.mjs):
// each one's name, colors, meals and menu. A straight port of ios/Shared/Schools.swift.
package app.netlify.hawkslunch.twa.widget;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.regex.Pattern;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

public final class School {
    public static final String HOST = "bigskylunch.com", SITE = "https://" + HOST + "/";
    /** The app's first address. It still works, for links and widgets from before the move. */
    private static final String FIRST_SITE = "https://hawkslunch.netlify.app/";
    /** The same page at the address the app uses now. */
    public static String current(String address) {
        return address.startsWith(FIRST_SITE) ? SITE + address.substring(FIRST_SITE.length()) : address;
    }
    /** The first school. Its menu keeps the address and the file name it always had. */
    public static final String FIRST = "hellgate";

    final String id, name, town;
    final int main;           // behind white words
    final int high;           // the highlight (black words read well on it)
    final boolean breakfast, lunch;

    School(String id, String name, String town, int main, int high, boolean breakfast, boolean lunch) {
        this.id = id; this.name = name; this.town = town; this.main = main; this.high = high;
        this.breakfast = breakfast; this.lunch = lunch;
    }

    /** What the widgets have before the list was ever loaded: the same as BUILT_IN in menu/schools.mjs (a test keeps them equal). */
    static final School HELLGATE = new School(FIRST, "Hellgate Hawks", "Missoula, Montana", 0xFF29610B, 0xFFF2C200, true, true);
    static final List<School> BUILT_IN = Collections.singletonList(HELLGATE);

    String menuUrl() { return SITE + (id.equals(FIRST) ? "data/menu.json" : "data/schools/" + id + "/menu.json"); }
    String menuFile() { return id.equals(FIRST) ? "menu.json" : "menu-" + id + ".json"; }

    static School find(List<School> list, String id) {
        for (School s : list) if (s.id.equals(id)) return s;
        return null;
    }

    // ---------- Parsing (strict: a school with anything odd is left out, never shown) ----------

    static final Pattern ID = Pattern.compile("^[a-z0-9][a-z0-9-]{0,39}$");
    private static final Pattern HEX = Pattern.compile("^#[0-9A-F]{6}$");

    static List<School> parse(String json) throws JSONException {
        JSONObject root = new JSONObject(json);
        JSONArray all = root.optJSONArray("schools");
        if (root.optInt("v") != 1 || all == null) throw new JSONException("not a list of schools");
        List<School> out = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        for (int i = 0; i < all.length(); i++) {
            JSONObject o = all.optJSONObject(i);
            JSONObject colors = o == null ? null : o.optJSONObject("colors");
            JSONArray meals = o == null ? null : o.optJSONArray("meals");
            if (colors == null || meals == null) continue;
            String id = o.optString("id"), main = colors.optString("main"), high = colors.optString("high");
            String name = Menu.text(o.opt("name"), 60), town = Menu.text(o.opt("town"), 60);   // a town is nice to have
            if (!ID.matcher(id).matches() || name == null || !HEX.matcher(main).matches() || !HEX.matcher(high).matches()) continue;
            Set<String> served = new HashSet<>();
            for (int j = 0; j < meals.length(); j++) served.add(meals.optString(j));
            boolean b = served.contains("breakfast"), l = served.contains("lunch");
            if ((b || l) && seen.add(id)) out.add(new School(id, name, town == null ? "" : town, color(main), color(high), b, l));
        }
        // An empty list is an answer (every school is off); a list with nothing usable in it is trouble.
        if (out.isEmpty() && all.length() > 0) throw new JSONException("no school in the list can be used");
        return out;
    }

    private static int color(String hex) { return 0xFF000000 | Integer.parseInt(hex.substring(1), 16); }
}
