/*
 * Copyright 2020 Google Inc.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *      http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */
package app.netlify.hawkslunch.twa;

import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.graphics.Matrix;
import android.graphics.Rect;
import android.graphics.drawable.Drawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowMetrics;
import android.widget.ImageView;

import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

import com.google.androidbrowserhelper.trusted.TwaProviderPicker;



public class LauncherActivity
        extends com.google.androidbrowserhelper.trusted.LauncherActivity {
    

    

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // Fill or refresh the home-screen widgets while the app is on screen (downloads are allowed now).
        app.netlify.hawkslunch.twa.widget.MenuWidget.refreshFromApp(this);
        // Setting an orientation crashes the app due to the transparent background on Android 8.0
        // Oreo and below. We only set the orientation on Oreo and above. This only affects the
        // splash screen and Chrome will still respect the orientation.
        // See https://github.com/GoogleChromeLabs/bubblewrap/issues/496 for details.
        if (Build.VERSION.SDK_INT > Build.VERSION_CODES.O) {
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
        } else {
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
        }
    }

    /*
     * The green opening screen is drawn three times, one after the other: by this app, by Chrome (a copy of the same
     * picture, which it fades out once the page is there) and by the website. The website's logo is in the middle of
     * the page, which is the space between the status bar and the navigation bar. The other two have to be in that very
     * place, or the logo doubles and drops a little while one fades into the next.
     */

    /** This app's own screen. The library centers the logo on the whole phone screen, bars included. */
    @Override
    public void setContentView(View screen) {
        final ImageView logo = findLogo(screen);
        if (logo != null) {
            logo.setScaleType(ImageView.ScaleType.CENTER); // not the matrix below, that one is for Chrome's copy
            ViewCompat.setOnApplyWindowInsetsListener(screen, (v, insets) -> {
                Insets bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
                logo.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return ViewCompat.onApplyWindowInsets(v, insets);
            });
        }
        super.setContentView(screen);
    }

    /**
     * Chrome's copy. Older Chromes put it between the bars, so centered is right. Newer ones spread it over the whole
     * screen, behind the bars, while the page still stays between them: those get the exact place instead.
     */
    @Override
    protected ImageView.ScaleType getSplashImageScaleType() {
        return placeInBrowser() == null ? ImageView.ScaleType.CENTER : ImageView.ScaleType.MATRIX;
    }

    @Override
    protected Matrix getSplashImageTransformationMatrix() {
        return placeInBrowser();
    }

    private Matrix placeInBrowser() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R || !browserDrawsBehindBars()) return null;
        Drawable logo = ContextCompat.getDrawable(this, R.drawable.splash);
        if (logo == null) return null;
        WindowMetrics window = getWindowManager().getCurrentWindowMetrics();
        Rect all = window.getBounds();
        android.graphics.Insets bars = window.getWindowInsets().getInsets(
                android.view.WindowInsets.Type.systemBars() | android.view.WindowInsets.Type.displayCutout());
        Matrix place = new Matrix();
        place.setTranslate(
                Math.round((bars.left + all.width() - bars.right - logo.getIntrinsicWidth()) / 2f),
                Math.round((bars.top + all.height() - bars.bottom - logo.getIntrinsicHeight()) / 2f));
        return place;
    }

    /**
     * Whether the browser that shows the app spreads its windows behind the phone's bars (on Android 11 and newer):
     * Chrome does since version 143, and Android 16 makes every browser do it that is built for Android 16.
     */
    private boolean browserDrawsBehindBars() {
        String browser = TwaProviderPicker.pickProvider(getPackageManager()).provider;
        if (browser == null) return false;
        try {
            if (Build.VERSION.SDK_INT >= 36
                    && getPackageManager().getApplicationInfo(browser, 0).targetSdkVersion >= 36) return true;
            String version = getPackageManager().getPackageInfo(browser, 0).versionName;
            return version != null && Integer.parseInt(version.split("\\.")[0]) >= 143;
        } catch (PackageManager.NameNotFoundException | NumberFormatException e) {
            return false;
        }
    }

    private static ImageView findLogo(View v) {
        if (v instanceof ImageView) return (ImageView) v;
        if (!(v instanceof ViewGroup)) return null;
        for (int i = 0; i < ((ViewGroup) v).getChildCount(); i++) {
            ImageView found = findLogo(((ViewGroup) v).getChildAt(i));
            if (found != null) return found;
        }
        return null;
    }

    @Override
    protected Uri getLaunchingUrl() {
        // A link or an old widget with the first address opens the same page at the new one, where the family's picks are.
        return Uri.parse(app.netlify.hawkslunch.twa.widget.School.current(super.getLaunchingUrl().toString()));
    }
}
