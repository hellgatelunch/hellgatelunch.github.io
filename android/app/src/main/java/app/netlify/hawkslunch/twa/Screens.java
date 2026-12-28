// The app's screens are inside the app, as in the iPhone app: they're the files of web/, which android/app/build.gradle packs
// into assets/screens. The web view asks for them at https://bigskylunch.com and gets them from here, so nothing on that site
// can change how the app looks, and it opens without a connection. What does come from the internet: the school list, the
// menus and the schools' logos (/data/…), and the pages Privacy and "Add to Google Calendar".
package app.netlify.hawkslunch.twa;

import android.content.res.AssetManager;
import android.webkit.WebResourceResponse;

import java.io.IOException;
import java.util.Collections;
import java.util.regex.Pattern;

final class Screens {
    private static final String FOLDER = "screens/";
    private static final Pattern PLAIN = Pattern.compile("^[A-Za-z0-9_-]+(?:[./][A-Za-z0-9_-]+)*$"); // no "..", no hidden files

    /** One of the packed files, or null: then the web view gets it from the internet. path: "/", "/app.js", "/fonts/….woff2" */
    static WebResourceResponse open(AssetManager assets, String path) {
        String name = path == null || path.isEmpty() || path.equals("/") ? "index.html" : path.substring(1);
        if (!PLAIN.matcher(name).matches()) return null;
        String kind = name.substring(name.lastIndexOf('.') + 1), type;
        switch (kind) {
            case "html": type = "text/html"; break;
            case "css": type = "text/css"; break;
            case "js": type = "text/javascript"; break;
            case "png": type = "image/png"; break;
            case "woff2": type = "font/woff2"; break;
            default: return null;
        }
        try {
            return new WebResourceResponse(type, type.startsWith("text/") ? "utf-8" : null, 200, "OK",
                    Collections.singletonMap("Cache-Control", "no-cache"), assets.open(FOLDER + name));
        } catch (IOException e) { return null; }
    }

    private Screens() { }
}
