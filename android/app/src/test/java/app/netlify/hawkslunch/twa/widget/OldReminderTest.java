// Updating from a version whose reminder lived in Chrome: one reminder, never two, and nobody loses theirs.
package app.netlify.hawkslunch.twa.widget;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import android.app.Application;
import android.app.Notification;

import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.Shadows;
import org.robolectric.annotation.Config;

@RunWith(RobolectricTestRunner.class)
@Config(sdk = 34, application = Application.class)
public class OldReminderTest {
    Application c;
    OldReminder s;

    @Before public void start() {
        c = RuntimeEnvironment.getApplication();
        Shadows.shadowOf(c).grantPermissions("android.permission.POST_NOTIFICATIONS");
        s = Robolectric.setupService(OldReminder.class);
    }

    private void comes() { s.onNotifyNotificationWithChannel("tomorrow-hellgate", -1, new Notification(), "General"); }
    private long rings() { return Shadows.shadowOf(c).getBroadcastIntents().stream().filter(i -> "app.netlify.hawkslunch.twa.REMIND".equals(i.getAction())).count(); }

    @Test public void takesOverWhenNobodySetIt() {
        assertTrue(s.onAreNotificationsEnabled("General"));
        comes();
        assertTrue(Reminder.isOn(c));
        assertEquals("19:30", Reminder.at(c));
        assertEquals("the app shows tonight's itself", 1, rings());
        assertFalse("from now on the old one is off", s.onAreNotificationsEnabled("General"));
        comes();
        assertEquals("only once", 1, rings());
    }

    @Test public void onlyTheAppsOwnWhenItsOn() {
        Reminder.at(c, "18:45");
        Reminder.on(c);
        assertFalse(s.onAreNotificationsEnabled("General"));
        comes();
        assertEquals("18:45", Reminder.at(c));
        assertEquals(0, rings());
    }

    @Test public void staysOffWhenTurnedOff() {
        Reminder.off(c);
        assertFalse(s.onAreNotificationsEnabled("General"));
        comes();
        assertFalse(Reminder.isOn(c));
        assertEquals(0, rings());
    }

    @Test public void onlyTheOldVersionsBrowserMayAsk() { assertNull(s.getTokenStore().load()); }
}
