// The reminder of the versions up to 1.0.41, which had their screens and their reminder in Chrome. Chrome still has it after
// the update: our server wakes Chrome at 7:30 PM, and Chrome asks this app whether to show it. Without an answer Chrome shows
// it by itself, next to the app's own reminder, and nothing in the app turns that off. So this answers:
//   The family has set the app's own reminder, on or off: no. Then Chrome drops the old one, for good.
//   They haven't touched it yet: they still have the old one on, so the app's own takes over, starting tonight.
// Can go once nobody updates from 1.0.41 or older any more.
package app.netlify.hawkslunch.twa.widget;

import android.annotation.SuppressLint;
import android.app.Notification;
import android.util.Base64;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.browser.trusted.Token;
import androidx.browser.trusted.TokenStore;
import androidx.browser.trusted.TrustedWebActivityService;

public class OldReminder extends TrustedWebActivityService {
    /** Which browser may ask: the one the old version used, as it wrote it down (androidbrowserhelper 2.8.0). Nobody else gets in. */
    private final TokenStore browser = new TokenStore() {
        @Override public void store(@Nullable Token token) { /* only the old version did that */ }

        @Nullable @Override public Token load() {
            String s = getSharedPreferences("com.google.androidbrowserhelper", MODE_PRIVATE).getString("SharedPreferencesTokenStore.TOKEN", null);
            return s == null ? null : Token.deserialize(Base64.decode(s, Base64.NO_WRAP | Base64.NO_PADDING));
        }
    };

    @NonNull @Override public TokenStore getTokenStore() { return browser; }

    @Override public boolean onAreNotificationsEnabled(@NonNull String channel) { return !Reminder.wasSet(this) && Reminder.allowed(this); }

    @SuppressLint("MissingPermission")
    @Override public boolean onNotifyNotificationWithChannel(@NonNull String tag, int id, @NonNull Notification old, @NonNull String channel) {
        Reminder.takeOver(this);
        return true;
    }
}
