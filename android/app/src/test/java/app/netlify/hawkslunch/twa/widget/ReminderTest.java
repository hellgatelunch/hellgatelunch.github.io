// The evening reminder's words and time. Run with:  ./gradlew testDebugUnitTest
package app.netlify.hawkslunch.twa.widget;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZonedDateTime;
import java.util.Iterator;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

public class ReminderTest {
    private static String file(String path) throws Exception { return new String(Files.readAllBytes(Paths.get(path)), StandardCharsets.UTF_8); }
    private static String[] words(JSONArray a) throws Exception { return new String[]{a.getString(0), a.getString(1)}; }

    /** The same words as the website's reminder, every evening of the menu file (test/run-tests.mjs writes the cases). */
    @Test public void saysWhatTheWebsiteSays() throws Exception {
        Menu menu = Menu.parse(file("../../web/data/menu.json"));
        JSONObject cases = new JSONObject(file("../../test/reminder-cases.json"));
        int said = 0;
        for (Iterator<String> it = cases.keys(); it.hasNext(); ) {
            String day = it.next();
            String[] plain = Reminder.message(menu, LocalDate.parse(day).plusDays(1), false, "");
            if (cases.isNull(day)) { assertNull(day, plain); continue; }
            JSONObject o = cases.getJSONObject(day);
            assertArrayEquals(day, words(o.getJSONArray("plain")), plain);
            assertArrayEquals(day, words(o.getJSONArray("named")), Reminder.message(menu, LocalDate.parse(day).plusDays(1), false, "Hellgate Hawks"));
            // In the morning it's the same, about today.
            String[] today = words(o.getJSONArray("plain")), named = words(o.getJSONArray("named"));
            today[0] = today[0].replaceFirst("^Tomorrow", "Today");
            named[0] = named[0].replaceFirst(", tomorrow", ", today");
            assertArrayEquals(day, today, Reminder.message(menu, LocalDate.parse(day).plusDays(1), true, ""));
            assertArrayEquals(day, named, Reminder.message(menu, LocalDate.parse(day).plusDays(1), true, "Hellgate Hawks"));
            said++;
        }
        assertTrue(said > 10);
    }

    @Test public void halfPastSevenInMontana() {
        ZonedDateTime noon = LocalDate.parse("2027-01-04").atTime(12, 0).atZone(Menu.TZ);
        assertEquals("2027-01-05T02:30:00Z", Reminder.next(noon, Reminder.FIRST).toInstant().toString());
        assertEquals("2027-01-06T02:30:00Z", Reminder.next(noon.withHour(19).withMinute(30), Reminder.FIRST).toInstant().toString());
        assertEquals("2027-06-02T01:30:00Z", Reminder.next(LocalDate.parse("2027-06-01").atTime(8, 0).atZone(Menu.TZ), Reminder.FIRST).toInstant().toString());
        assertEquals("2027-01-05T13:45:00Z", Reminder.next(noon, 6 * 60 + 45).toInstant().toString());
    }

    /** Due from the picked time on, for a while; never today's lunch after 2 PM, never past midnight. */
    @Test public void due() {
        Object[][] cases = {{19, 29, 1170, false}, {19, 30, 1170, true}, {22, 29, 1170, true}, {22, 30, 1170, false}, {6, 45, 405, true}, {6, 44, 405, false},
                {9, 45, 405, false}, {13, 59, 13 * 60, true}, {14, 0, 13 * 60, false}, {23, 59, 23 * 60, true}, {0, 10, 23 * 60, false}, {14, 0, 14 * 60, true}};
        for (Object[] c : cases) assertEquals(c[0] + ":" + c[1] + " for " + c[2], c[3], Reminder.due(LocalTime.of((int) c[0], (int) c[1]), (int) c[2]));
    }

    /** However late the phone rings each alarm (up to 3/4 of the wait, an hour at most), the reminder is never early and at most 8 minutes late. */
    @Test public void nearlyOnTime() {
        for (double late = 0; late <= 1; late += .25) for (long left = 60_000; left < 26 * 3600_000L; left += 7 * 60_000) {
            long at = 0, rings = 0;
            while (at < left) {
                long wait = Reminder.sleep(left - at);
                at += wait + (long) (late * Math.min(.75 * wait, 3600_000));
                assertTrue("too many alarms", ++rings < 12);
            }
            assertTrue(left / 60_000 + " min away, " + late + ": " + (at - left) / 60_000.0 + " min late", at - left <= 8 * 60_000);
        }
    }

    @Test public void welcomes() {
        assertEquals("You'll get tomorrow's lunch at 7:30 PM on school nights.", Reminder.welcome(1170));
        assertEquals("You'll get the day's lunch at 6:05 AM on school days.", Reminder.welcome(365));
        assertEquals("You'll get the day's lunch at 12:00 PM on school days.", Reminder.welcome(720));
    }

    @Test public void nothingWithoutAMenu() { assertNull(Reminder.message(null, LocalDate.parse("2027-01-04"), false, "")); }
}
