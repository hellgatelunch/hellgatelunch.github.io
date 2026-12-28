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
            String[] plain = Reminder.message(menu, LocalDate.parse(day), "");
            if (cases.isNull(day)) { assertNull(day, plain); continue; }
            JSONObject o = cases.getJSONObject(day);
            assertArrayEquals(day, words(o.getJSONArray("plain")), plain);
            assertArrayEquals(day, words(o.getJSONArray("named")), Reminder.message(menu, LocalDate.parse(day), "Hellgate Hawks"));
            said++;
        }
        assertTrue(said > 10);
    }

    @Test public void halfPastSevenInMontana() {
        ZonedDateTime noon = LocalDate.parse("2027-01-04").atTime(12, 0).atZone(Menu.TZ);
        assertEquals("2027-01-05T02:30:00Z", Reminder.next(noon).toInstant().toString());
        assertEquals("2027-01-06T02:30:00Z", Reminder.next(noon.withHour(19).withMinute(30)).toInstant().toString());
        assertEquals("2027-06-02T01:30:00Z", Reminder.next(LocalDate.parse("2027-06-01").atTime(8, 0).atZone(Menu.TZ)).toInstant().toString());
    }

    @Test public void nothingWithoutAMenu() { assertNull(Reminder.message(null, LocalDate.parse("2027-01-04"), "")); }
}
