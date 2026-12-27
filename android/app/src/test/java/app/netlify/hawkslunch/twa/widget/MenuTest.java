// Plain-Java checks of the widget's menu rules against the menu file bundled with the website
// (web/data/menu.json, November 2026). Run with:  ./gradlew testDebugUnitTest
package app.netlify.hawkslunch.twa.widget;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.time.LocalDate;
import java.time.ZonedDateTime;
import java.util.List;

import org.junit.BeforeClass;
import org.junit.Test;

public class MenuTest {
    static Menu menu;

    @BeforeClass
    public static void load() throws Exception {
        // Gradle runs unit tests from the app module's folder.
        String json = new String(Files.readAllBytes(Paths.get("../../web/data/menu.json")), StandardCharsets.UTF_8);
        menu = Menu.parse(json);
    }

    static ZonedDateTime at(String date, int hour) {
        return LocalDate.parse(date).atTime(hour, 0).atZone(Menu.TZ);
    }

    @Test public void morningShowsToday() {
        Menu.Pick p = menu.pick(at("2026-11-16", 9));
        assertTrue(p.ok);
        assertEquals("Today", p.label);
        assertEquals(LocalDate.parse("2026-11-16"), p.day);
    }

    @Test public void afterTwoShowsTomorrow() {
        Menu.Pick p = menu.pick(at("2026-11-16", 14));
        assertTrue(p.ok);
        assertEquals("Tomorrow", p.label);
        assertEquals(LocalDate.parse("2026-11-17"), p.day);
    }

    @Test public void fridayAfternoonSkipsTheWeekend() {
        Menu.Pick p = menu.pick(at("2026-11-20", 15));
        assertTrue(p.ok);
        assertEquals(LocalDate.parse("2026-11-23"), p.day);
        assertEquals("Monday, Nov 23", p.label);
    }

    @Test public void weekendsAreNotSchoolDays() {
        assertFalse(menu.isSchoolDay(LocalDate.parse("2026-11-21")));
    }

    @Test public void mealsReadLikeTheWebsite() {
        Menu.Serving lunch = menu.serving(Menu.Meal.LUNCH, LocalDate.parse("2026-11-16"));
        Menu.Serving breakfast = menu.serving(Menu.Meal.BREAKFAST, LocalDate.parse("2026-11-16"));
        assertNotNull(lunch);
        assertNotNull(breakfast);
        assertEquals("Beef Meatball Sub/Cheese", Menu.text(lunch)[0]);
        assertEquals("Mini Waffles", Menu.text(breakfast)[0]);
        assertTrue(Menu.text(lunch)[1].contains(" · "));
    }

    @Test public void breaksTypedDayByDay() throws Exception {
        Menu m = Menu.parse("{\"days\":{\"2027-01-05\":{\"items\":[\"Chili\"]}},\"break\":{\"days\":{\"2027-01-05\":{\"items\":[\"Trail Mix\"]},\"2027-01-06\":{\"items\":[\"Milk\"]}}}}");
        assertEquals("Trail Mix", Menu.text(m.serving(Menu.Meal.BREAK, LocalDate.parse("2027-01-05")))[0]);
        assertNull("no school that day", m.serving(Menu.Meal.BREAK, LocalDate.parse("2027-01-06")));
    }

    @Test public void theListOfSchools() throws Exception {
        String json = new String(Files.readAllBytes(Paths.get("../../web/data/schools.json")), StandardCharsets.UTF_8);
        List<School> list = School.parse(json);
        assertEquals("Hellgate is the only one", 1, list.size());
        School h = list.get(0), b = School.HELLGATE;
        assertEquals(b.id, h.id); assertEquals(b.name, h.name); assertEquals(b.town, h.town);
        assertEquals(b.main, h.main); assertEquals(b.high, h.high);
        assertTrue(h.breakfast && h.lunch && b.breakfast && b.lunch);
        assertEquals("https://hawkslunch.netlify.app/data/menu.json", h.menuUrl());
        assertEquals("menu.json", h.menuFile());
    }

    @Test public void oddSchoolsAreLeftOut() throws Exception {
        String ok = "{\"id\":\"river-bend\",\"name\":\"River Bend School\",\"town\":\"Billings, Montana\",\"colors\":{\"main\":\"#1D4F91\",\"high\":\"#FFC72C\"},\"meals\":[\"lunch\"]}";
        String[] odd = {ok.replace("river-bend", "../x"), ok.replace("#1D4F91", "red"), ok.replace("[\"lunch\"]", "[]"), ok.replace("River Bend School", "<b>River</b>"), ok, "7"};
        List<School> list = School.parse("{\"v\":1,\"schools\":[" + ok + "," + String.join(",", odd) + "]}");
        assertTrue("every school is off", School.parse("{\"v\":1,\"schools\":[]}").isEmpty());
        try { School.parse("{\"v\":1,\"schools\":[" + odd[0] + "," + odd[1] + "]}"); org.junit.Assert.fail("nothing usable is trouble"); } catch (org.json.JSONException expected) { }
        assertEquals(1, list.size());
        School s = list.get(0);
        assertEquals(0xFF1D4F91, s.main);
        assertFalse(s.breakfast);
        assertEquals("https://hawkslunch.netlify.app/data/schools/river-bend/menu.json", s.menuUrl());
        assertEquals("menu-river-bend.json", s.menuFile());
        // The menu planner has no towns.
        for (String t : new String[]{"\"town\":\"\"", "\"town\":null"})
            assertEquals("", School.parse("{\"v\":1,\"schools\":[" + ok.replace("\"town\":\"Billings, Montana\"", t) + "]}").get(0).town);
    }

    @Test public void labels() {
        assertEquals("Tue, Dec 8", Menu.shortLabel(LocalDate.parse("2026-12-08")));
        assertEquals("Tuesday, Dec 8", Menu.longLabel(LocalDate.parse("2026-12-08")));
    }
}
