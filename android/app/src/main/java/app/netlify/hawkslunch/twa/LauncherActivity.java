// The app's one screen. It draws the pages packed inside the app (Screens.java) with the phone's own web view: no browser is
// involved, so there is no "Running in Chrome", and none of Chrome's settings can change how the app looks.
//
// The page and the app talk over "BigSkyApp" (web/app.js, web/school.js), which only our own address can see. The page says:
//   {"do": "drawn"}                                  the page's own opening screen is on the screen
//   {"do": "bars", "light": "#F2F3F1", "dark": "#0F110F"}   what color goes behind the phone's bars
//   {"do": "reminder", "set": "on" | "off", "at": "19:30", "schools": ["hellgate"]}   the lunch reminder; without "set" or "at" it only asks
// and the app answers {"reminder": "on" | "off" | "blocked", "at": "19:30", "asked": true} (asked: the family just changed something).
package app.netlify.hawkslunch.twa;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.content.res.ColorStateList;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import app.netlify.hawkslunch.twa.widget.MenuWidget;
import app.netlify.hawkslunch.twa.widget.Reminder;
import app.netlify.hawkslunch.twa.widget.School;

public class LauncherActivity extends Activity {
    private static final int ASK_NOTIFICATIONS = 1;

    private FrameLayout screen;       // the whole window: its color is what's behind the phone's bars
    private WebView web;
    private View opening;             // the green screen with the logo, until the page shows the same one
    private View offline;             // "No connection": only for the pages that aren't in the app (Privacy)
    private int green, barsLight, barsDark;
    private JavaScriptReplyProxy page;
    private List<String> asking;      // the schools of a reminder that waits for the phone's own question
    private boolean failed;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        green = barsLight = barsDark = getColor(R.color.opening);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);

        screen = new FrameLayout(this);
        ViewCompat.setOnApplyWindowInsetsListener(screen, (v, insets) -> {
            // The page sits between the phone's bars, and above the keyboard on the "Find your school" page.
            Insets in = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout() | WindowInsetsCompat.Type.ime());
            v.setPadding(in.left, in.top, in.right, in.bottom);
            return WindowInsetsCompat.CONSUMED;
        });
        makeWeb();
        opening = openingScreen();
        screen.addView(opening, full());
        setContentView(screen);
        // After setContentView: that's when the window takes these from the theme, over anything set before.
        getWindow().setStatusBarColor(Color.TRANSPARENT);
        getWindow().setNavigationBarColor(Color.TRANSPARENT);
        if (Build.VERSION.SDK_INT >= 29) getWindow().setNavigationBarContrastEnforced(false);
        paintBars();
        if (Build.VERSION.SDK_INT >= 33) getOnBackInvokedDispatcher().registerOnBackInvokedCallback(0, this::back);

        web.loadUrl(address(getIntent()));
        MenuWidget.refreshFromApp(this);   // the widgets get what the app gets
        Reminder.keepGoing(this);
    }

    private static FrameLayout.LayoutParams full() {
        return new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
    }

    /** The page's middle is the space between the phone's bars, and so is this screen's: the logo doesn't move when one takes over. */
    private View openingScreen() {
        ImageView logo = new ImageView(this);
        logo.setImageResource(R.drawable.splash);
        logo.setScaleType(ImageView.ScaleType.CENTER);
        logo.setBackgroundColor(green);
        return logo;
    }

    // ---------- The page ----------

    @SuppressLint("SetJavaScriptEnabled")
    private void makeWeb() {
        web = new WebView(this);
        web.setBackgroundColor(Color.TRANSPARENT);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.setVerticalScrollBarEnabled(false);
        WebSettings set = web.getSettings();
        set.setJavaScriptEnabled(true);
        set.setDomStorageEnabled(true);
        set.setUseWideViewPort(true);
        set.setTextZoom(100);             // the page's own sizes, as in Chrome
        set.setAllowFileAccess(false);
        set.setAllowContentAccess(false);
        set.setGeolocationEnabled(false);
        set.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        set.setUserAgentString(set.getUserAgentString() + " BigSkyLunch/" + BuildConfig.VERSION_NAME);
        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) WebView.setWebContentsDebuggingEnabled(true);
        web.setWebViewClient(new Client());
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER))
            WebViewCompat.addWebMessageListener(web, "BigSkyApp", Collections.singleton("https://" + School.HOST),
                    (view, message, from, mainFrame, reply) -> { if (mainFrame) { page = reply; hear(message.getData()); } });
        screen.addView(web, 0, full());
    }

    /** Where a tap on the icon, a widget, a link or a reminder goes. Only ever our own pages. */
    private static String address(Intent i) { return address(i == null ? null : i.getData()); }
    private static String address(Uri to) {
        Uri at = to == null ? null : Uri.parse(School.current(to.toString()));
        if (at == null || !ours(at)) return School.SITE + "?menu";
        String path = at.getPath(), query = at.getEncodedQuery();
        if ((path == null || path.isEmpty() || path.equals("/")) && (query == null || query.isEmpty())) return School.SITE + "?menu"; // not the front page
        return at.toString();
    }

    private static boolean ours(Uri u) { return "https".equals(u.getScheme()) && School.HOST.equals(u.getHost()) && u.getPort() == -1 && u.getUserInfo() == null; }

    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        if (i.getData() != null) web.loadUrl(address(i)); // the icon alone just brings the app back, as it was
    }

    private final class Client extends WebViewClient {
        /** The app's own files come out of the app. Everything else (null) comes from the internet. */
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
            return "GET".equals(r.getMethod()) && ours(r.getUrl()) ? Screens.open(getAssets(), r.getUrl().getPath()) : null;
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            Uri to = Uri.parse(School.current(r.getUrl().toString()));
            if (ours(to)) {
                String page = address(to);
                if (page.equals(r.getUrl().toString())) return false;
                v.loadUrl(page);
                return true;
            }
            // Mail, a calendar, another website: the app for that opens it.
            String kind = to.getScheme();
            if ("https".equals(kind) || "http".equals(kind) || "mailto".equals(kind) || "webcal".equals(kind)) {
                try { startActivity(new Intent(Intent.ACTION_VIEW, to).addCategory(Intent.CATEGORY_BROWSABLE)); }
                catch (ActivityNotFoundException e) { /* this phone has nothing for it */ }
            }
            return true;
        }

        @Override
        public void onPageStarted(WebView v, String url, Bitmap icon) { failed = false; }

        @Override
        public void onPageFinished(WebView v, String url) {
            if (failed) return;
            if (offline != null) { screen.removeView(offline); offline = null; }
            v.postDelayed(LauncherActivity.this::showPage, 2500); // a page that doesn't say it's drawn (privacy, help)
        }

        @Override
        public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
            if (!r.isForMainFrame()) return;
            failed = true;
            noConnection();
        }

        @Override
        public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) { // the phone needed the memory: start over
            screen.removeView(web);
            web.destroy();
            page = null;
            makeWeb();
            web.loadUrl(School.SITE + "?menu");
            return true;
        }
    }

    /** The page has the same green screen up by now, so this one can go, at once. */
    private void showPage() {
        if (opening == null || failed) return;
        screen.removeView(opening);
        opening = null;
    }

    private void noConnection() {
        if (offline != null) return;
        float dp = getResources().getDisplayMetrics().density;
        int color = dark() ? barsDark : barsLight, ink = bright(color) ? 0xFF141613 : Color.WHITE; // the page's own colors
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setBackgroundColor(color);
        box.setPadding(Math.round(32 * dp), 0, Math.round(32 * dp), 0);
        TextView words = new TextView(this);
        words.setText(R.string.no_connection);
        words.setTextColor(ink);
        words.setTextSize(20);
        words.setGravity(Gravity.CENTER);
        TextView again = new TextView(this);
        again.setText(R.string.try_again);
        again.setTextColor(color);
        again.setTextSize(18);
        again.setTypeface(again.getTypeface(), android.graphics.Typeface.BOLD);
        again.setGravity(Gravity.CENTER);
        again.setBackgroundResource(R.drawable.button);
        again.setBackgroundTintList(ColorStateList.valueOf(ink));
        again.setOnClickListener(v -> web.reload());
        LinearLayout.LayoutParams at = new LinearLayout.LayoutParams(Math.round(200 * dp), Math.round(56 * dp));
        at.topMargin = Math.round(24 * dp);
        box.addView(words);
        box.addView(again, at);
        offline = box;
        screen.addView(offline, full());
    }

    // ---------- The phone's bars, back, light and dark ----------

    private boolean dark() { return (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES; }

    private static boolean bright(int color) { return Color.red(color) * .299 + Color.green(color) * .587 + Color.blue(color) * .114 > 150; }

    private void paintBars() {
        int color = dark() ? barsDark : barsLight;
        screen.setBackgroundColor(color);
        getWindow().setBackgroundDrawable(new ColorDrawable(color)); // newer phones tint the three buttons' bar with this
        boolean bright = bright(color);
        WindowInsetsControllerCompat c = WindowCompat.getInsetsController(getWindow(), screen);
        c.setAppearanceLightStatusBars(bright);
        c.setAppearanceLightNavigationBars(bright);
    }

    @Override
    public void onConfigurationChanged(Configuration now) {
        super.onConfigurationChanged(now);
        paintBars();
    }

    @SuppressWarnings("deprecation")
    @SuppressLint("GestureBackNavigation")
    @Override
    public void onBackPressed() { back(); } // Android 12 and older

    private void back() {
        if (web.canGoBack()) web.goBack(); else moveTaskToBack(true);
    }

    @Override protected void onPause() { super.onPause(); web.onPause(); }
    @Override protected void onResume() {
        super.onResume();
        web.onResume();
        if (page != null) answer(false);   // notifications may have been allowed or blocked in the phone's settings
    }
    @Override protected void onDestroy() { screen.removeView(web); web.destroy(); super.onDestroy(); }

    // ---------- What the page says ----------

    private void hear(String said) {
        try {
            JSONObject o = new JSONObject(said);
            switch (o.optString("do")) {
                case "drawn": web.post(this::showPage); break;
                case "bars":
                    barsLight = Color.parseColor(o.getString("light"));
                    barsDark = Color.parseColor(o.getString("dark"));
                    paintBars();
                    break;
                case "reminder": reminder(o); break;
                default:
            }
        } catch (JSONException | IllegalArgumentException e) { /* not something this version knows */ }
    }

    private void reminder(JSONObject o) {
        List<String> schools = new ArrayList<>();
        JSONArray a = o.optJSONArray("schools");
        for (int i = 0; a != null && i < a.length(); i++) schools.add(a.optString(i));
        Reminder.schools(this, schools);
        String want = o.optString("set"), at = o.optString("at");
        if (!at.isEmpty()) { Reminder.at(this, at); if (want.isEmpty()) { answer(true); return; } }
        if (want.equals("off")) { Reminder.off(this); answer(true); }
        else if (!want.equals("on")) answer(false);
        else if (Reminder.allowed(this)) { Reminder.on(this); answer(true); }
        else if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            asking = schools;
            Reminder.askedOnce(this);
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, ASK_NOTIFICATIONS);
        } else answer(true);
    }

    @Override
    public void onRequestPermissionsResult(int what, String[] names, int[] answers) {
        if (what != ASK_NOTIFICATIONS || asking == null) return;
        asking = null;
        if (Reminder.allowed(this)) Reminder.on(this);
        answer(true);
    }

    /** The phone won't show our notifications, and asking again isn't possible: only its settings can change that. */
    private boolean blocked() {
        if (Reminder.allowed(this)) return false;
        if (Build.VERSION.SDK_INT < 33 || checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) return true;
        return Reminder.wasAsked(this) && !shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS);
    }

    private void answer(boolean asked) {
        if (page == null) return;
        String now = blocked() ? "blocked" : Reminder.isOn(this) && Reminder.allowed(this) ? "on" : "off";
        page.postMessage("{\"reminder\":\"" + now + "\",\"at\":\"" + Reminder.at(this) + "\",\"asked\":" + asked + "}");
    }
}
