// Draws the real widgets with Android's own code, on this computer: anything a home-screen widget isn't allowed to do
// ("Can't load widget") fails here. The pictures are in android/app/build/widgets/.
package app.netlify.hawkslunch.twa.widget;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProviderInfo;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.RemoteViews;
import android.widget.TextView;

import app.netlify.hawkslunch.twa.R;

import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.time.LocalDate;
import java.time.ZonedDateTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.Shadows;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.GraphicsMode;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34, application = android.app.Application.class, qualifiers = "w400dp-h800dp-xxhdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
public class WidgetTest {
    static final School RIVER = new School("river-bend", "River Bend Middle School", "Billings, Montana", 0xFF1D4F91, 0xFFFFC72C, true, true);
    static final School CEDAR = new School("cedar-creek", "Cedar Creek", "Helena, Montana", 0xFF5B2B82, 0xFFC6C9CA, false, true);
    static final ZonedDateTime MORNING = LocalDate.parse("2026-11-17").atTime(9, 0).atZone(Menu.TZ);
    Context c;
    Menu menu;

    @Before public void load() throws Exception {
        c = RuntimeEnvironment.getApplication();
        menu = Menu.parse(new String(Files.readAllBytes(Paths.get("../../web/data/menu.json")), StandardCharsets.UTF_8));
    }

    private View draw(String name, MenuWidget w, School s, boolean several, Menu m, int wide, int high) throws Exception {
        RemoteViews v = w.render(c, new MenuWidget.Look(s, several, "Big Sky Lunch"), m, MORNING);
        v.setInt(R.id.card, "setColorFilter", (s == null ? School.HELLGATE : s).main);
        View out = v.apply(c, new FrameLayout(c));
        float d = c.getResources().getDisplayMetrics().density;
        int W = Math.round(wide * d), H = Math.round(high * d);
        out.measure(View.MeasureSpec.makeMeasureSpec(W, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(H, View.MeasureSpec.EXACTLY));
        out.layout(0, 0, W, H);
        Bitmap b = Bitmap.createBitmap(W, H, Bitmap.Config.ARGB_8888);
        out.draw(new Canvas(b));
        File dir = new File("build/widgets"); dir.mkdirs();
        try (FileOutputStream f = new FileOutputStream(new File(dir, name + ".png"))) { b.compress(Bitmap.CompressFormat.PNG, 100, f); }
        assertEquals(name + ": the school's color", (s == null ? School.HELLGATE : s).main, b.getPixel(W / 2, Math.round(4 * d)));
        return out;
    }
    private static String text(View v, int id) { return ((TextView) v.findViewById(id)).getText().toString(); }

    @Test public void everySizeForEverySchool() throws Exception {
        School[] schools = {School.HELLGATE, RIVER, CEDAR, null};
        for (int i = 0; i < schools.length; i++) {
            School s = schools[i];
            Menu m = s == null ? null : menu;
            String n = i + "-" + (s == null ? "none" : s.id);
            boolean several = i > 0;
            View thin = draw(n + "-1thin", new MenuWidget.LunchWidget(), s, several, m, 170, 64);
            View small = draw(n + "-2small", new MenuWidget.TodayWidget(), s, several, m, 170, 170);
            View day = draw(n + "-3medium", new MenuWidget.DayWidget(), s, several, m, 360, 170);
            View week = draw(n + "-4large", new MenuWidget.WeekWidget(), s, several, m, 360, 360);
            if (s == null) {
                assertEquals("Tap to pick a school", text(thin, R.id.main));
                assertEquals("Tap to pick a school", text(week, R.id.note));
                continue;
            }
            assertEquals(several ? "TODAY · " + s.name.toUpperCase() : "TODAY · TUE 17", text(thin, R.id.title));
            assertEquals("names the school only when there are several", several ? View.VISIBLE : View.GONE, small.findViewById(R.id.school).getVisibility());
            assertEquals(several ? s.name.toUpperCase() : "BIG SKY LUNCH", text(week, R.id.title));
            assertEquals("no breakfast where none is served", s.breakfast ? View.VISIBLE : View.GONE, day.findViewById(R.id.b_col).getVisibility());
            assertEquals(s.breakfast, text(week, R.id.r1_sub).contains("Breakfast"));
            assertEquals("only today is highlighted", View.VISIBLE, week.findViewById(R.id.r1_on).getVisibility());
            assertEquals(View.INVISIBLE, week.findViewById(R.id.r0_on).getVisibility());
        }
    }

    /** A widget on the home screen, without the download it would start by itself. */
    private int place(AppWidgetManager mgr, int id) {
        AppWidgetProviderInfo info = new AppWidgetProviderInfo();
        info.provider = new ComponentName(c, MenuWidget.TodayWidget.class);
        Shadows.shadowOf(mgr).addBoundWidget(id, info);
        return id;
    }

    @Test public void aWidgetKeepsItsSchool() throws Exception {
        AppWidgetManager mgr = AppWidgetManager.getInstance(c);
        int[] ids = {place(mgr, 11), place(mgr, 12)};
        List<School> one = School.BUILT_IN, three = Arrays.asList(School.HELLGATE, RIVER, CEDAR);
        // Only one school: nothing to pick, and it stays that one when others come.
        MenuWidget.drawAll(c, one);
        assertEquals("hellgate", MenuWidget.chosen(c, ids[0]));
        MenuWidget.choose(c, ids[1], "river-bend");
        MenuWidget.drawAll(c, three);
        assertEquals("hellgate", MenuWidget.chosen(c, ids[0]));
        assertEquals("river-bend", MenuWidget.chosen(c, ids[1]));
        // A new one among several isn't picked for them, and one that's gone isn't swapped for another.
        int late = place(mgr, 13);
        MenuWidget.drawAll(c, three);
        assertNull(MenuWidget.chosen(c, late));
        MenuWidget.drawAll(c, one);
        assertEquals("river-bend", MenuWidget.chosen(c, ids[1]));
        new MenuWidget.TodayWidget().onDeleted(c, new int[]{ids[1]});
        assertNull(MenuWidget.chosen(c, ids[1]));
    }

    @Test public void tapsOpenTheWidgetsSchool() {
        Intent plain = Shadows.shadowOf(MenuWidget.openApp(c, null)).getSavedIntent(), river = Shadows.shadowOf(MenuWidget.openApp(c, RIVER)).getSavedIntent();
        assertNull(plain.getData());
        assertEquals("https://bigskylunch.com/?school=river-bend", String.valueOf(river.getData()));
        assertFalse("two different taps", plain.filterEquals(river));
    }

    @Test public void theFirstAddressOpensTheSamePageAtTheNewOne() {
        assertEquals("https://bigskylunch.com/?school=river-bend", School.current("https://hawkslunch.netlify.app/?school=river-bend"));
        assertEquals("https://bigskylunch.com/", School.current("https://hawkslunch.netlify.app/"));
        assertEquals("https://bigskylunch.com/privacy/", School.current("https://bigskylunch.com/privacy/"));
        assertEquals("https://hawkslunch.netlify.app.example/", School.current("https://hawkslunch.netlify.app.example/"));
    }

    private static JSONObject json(School s) throws Exception {
        return new JSONObject().put("id", s.id).put("name", s.name).put("town", s.town).put("meals", new JSONArray().put("breakfast").put("lunch"))
                .put("colors", new JSONObject().put("main", String.format("#%06X", s.main & 0xFFFFFF)).put("high", String.format("#%06X", s.high & 0xFFFFFF)));
    }
    private void save(String name, String text) throws Exception {
        Files.write(new File(c.getFilesDir(), name).toPath(), text.getBytes(StandardCharsets.UTF_8));
    }

    @Test public void pickingASchoolForAWidget() throws Exception {
        AppWidgetManager mgr = AppWidgetManager.getInstance(c);
        int id = place(mgr, 21);
        // Everything is on the phone already, so nothing is downloaded here.
        String empty = "{\"months\":{},\"days\":{},\"noLunch\":[]}";
        JSONArray all = new JSONArray();
        for (School s : new School[]{CEDAR, School.HELLGATE, RIVER}) { all.put(json(s)); save(s.menuFile(), empty); }
        save(MenuWidget.SCHOOLS, new JSONObject().put("v", 1).put("schools", all).toString());

        PickSchoolActivity a = Robolectric.buildActivity(PickSchoolActivity.class, new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id)).setup().get();
        assertFalse(a.isFinishing());
        View page = a.findViewById(android.R.id.content);
        Bitmap b = Bitmap.createBitmap(page.getWidth(), page.getHeight(), Bitmap.Config.ARGB_8888);
        page.draw(new Canvas(b));
        new File("build/widgets").mkdirs(); // this test can be the first to run
        try (FileOutputStream f = new FileOutputStream("build/widgets/9-pick.png")) { b.compress(Bitmap.CompressFormat.PNG, 100, f); }
        ArrayList<View> found = new ArrayList<>();
        page.findViewsWithText(found, "River Bend Middle School, Billings, Montana", View.FIND_VIEWS_WITH_CONTENT_DESCRIPTION);
        assertEquals(1, found.size());
        found.get(0).performClick();
        assertEquals("river-bend", MenuWidget.chosen(c, id));
        assertTrue(a.isFinishing());
        assertEquals("the home screen keeps the widget", android.app.Activity.RESULT_OK, Shadows.shadowOf(a).getResultCode());
    }

    @Test public void theSchoolListClosesForWidgetsThatArentOurs() {
        PickSchoolActivity a = Robolectric.buildActivity(PickSchoolActivity.class, new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, 987)).create().get();
        assertTrue(a.isFinishing());
        assertNotNull(a);
    }
}
