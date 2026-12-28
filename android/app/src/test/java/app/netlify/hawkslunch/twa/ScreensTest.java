// The screens packed inside the app: everything the page asks for is there, and what must be fresh isn't.
package app.netlify.hawkslunch.twa;

import static org.junit.Assert.*;

import android.content.res.AssetManager;
import android.webkit.WebResourceResponse;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34)
public class ScreensTest {
    private final AssetManager assets = RuntimeEnvironment.getApplication().getAssets();

    private String text(String path) throws Exception {
        WebResourceResponse r = Screens.open(assets, path);
        assertNotNull(path + " is in the app", r);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try (InputStream in = r.getData()) { byte[] b = new byte[8192]; for (int n; (n = in.read(b)) > 0; ) out.write(b, 0, n); }
        return out.toString("UTF-8");
    }

    @Test public void everythingThePageAsksFor() throws Exception {
        String page = text("/");
        assertEquals(page, text("/index.html"));
        int n = 0;
        for (Matcher m = Pattern.compile("(?:src|href)=\"([^\":#]+\\.(?:js|css|png|woff2))\"").matcher(page); m.find(); n++) text("/" + m.group(1));
        assertTrue("scripts, styles and pictures: " + n, n >= 8);
        n = 0;
        for (Matcher m = Pattern.compile("url\\(\"?([^\")]+\\.woff2)\"?\\)").matcher(text("/style.css")); m.find(); n++) text("/" + m.group(1));
        assertTrue("letters: " + n, n >= 4);
    }

    @Test public void noFrontPage() throws Exception {
        String page = text("/");
        assertFalse(page.contains("id=\"front\"") || page.contains("Bring Big Sky Lunch to your school"));
        assertTrue(page.contains("id=\"pick\"") && page.contains("id=\"tabs\"") && page.trim().endsWith("</html>"));
    }

    @Test public void theRestComesFromTheInternet() {
        for (String path : new String[]{"/data/schools.json", "/data/menu.json", "/data/schools/pine-ridge/menu.json", "/data/schools/pine-ridge/logo-1.png", "/privacy/", "/google/",
                "/support/", "/sw.js", "/front.css", "/calendar.ics", "/../screens/app.js", "/fonts/../app.js", "//app.js", "/fonts", "/.well-known/assetlinks.json"})
            assertNull(path, Screens.open(assets, path));
    }

    @Test public void kinds() {
        assertEquals("text/html", Screens.open(assets, "/").getMimeType());
        assertEquals("text/javascript", Screens.open(assets, "/app.js").getMimeType());
        assertEquals("text/css", Screens.open(assets, "/style.css").getMimeType());
        assertEquals("image/png", Screens.open(assets, "/img/hawks-logo.png").getMimeType());
        assertEquals("font/woff2", Screens.open(assets, "/fonts/roboto-latin-700-normal.woff2").getMimeType());
    }
}
