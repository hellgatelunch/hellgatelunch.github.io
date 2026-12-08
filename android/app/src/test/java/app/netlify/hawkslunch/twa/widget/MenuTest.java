// Plain-Java checks of the widget's menu rules against the menu file bundled with the website
// (web/data/menu.json, November 2026). Run with:  ./gradlew testDebugUnitTest
package app.netlify.hawkslunch.twa.widget;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.time.LocalDate;
import java.time.ZonedDateTime;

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

    @Test public void labels() {
        assertEquals("Tue, Dec 8", Menu.shortLabel(LocalDate.parse("2026-12-08")));
        assertEquals("Tuesday, Dec 8", Menu.longLabel(LocalDate.parse("2026-12-08")));
    }
}
