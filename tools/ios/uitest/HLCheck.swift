// Uses the iPhone app the way a parent would, in the simulator: swipes, taps, the arrows, School and Home, the month.
// The date is set to Wednesday, December 9, 2026, 9 AM. Run by .github/workflows/ios-preview.yml.
import XCTest

final class HLCheck: XCTestCase {
    let app = XCUIApplication(bundleIdentifier: "com.l33dot.hawkslunch")

    /// A copy of the site on the same Mac, with Hellgate's real menus (or made-up schools).
    private let site = ["-HLSite", "http://localhost:8791/"]

    override func setUp() { continueAfterFailure = true }

    private func open(_ extra: [String] = []) {
        app.launchArguments = ["-HLNow", "2026-12-09-09", "-hl-likes-hint", "YES", "-hl-likes", "()", "-hl-plan", "{}"] + site + extra
        app.launch()
        XCTAssertTrue(text("Wednesday").waitForExistence(timeout: 40), "the app didn't open")
        // The date is there before the menu is, and a Mac that's far too busy can need a while for the menu.
        XCTAssertTrue(app.staticTexts["Week At A Glance"].waitForExistence(timeout: 60), "the menu didn't show up")
        sleep(3)
    }
    private func text(_ s: String) -> XCUIElement { app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@", s)).firstMatch }
    private func button(_ s: String) -> XCUIElement { app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", s)).firstMatch }
    private func at(_ x: Double, _ y: Double) -> XCUICoordinate { app.windows.firstMatch.coordinate(withNormalizedOffset: CGVector(dx: x, dy: y)) }
    /// A finger moving across the page at height y.
    private func swipe(_ y: Double, back: Bool = false) {
        at(back ? 0.2 : 0.8, y).press(forDuration: 0.02, thenDragTo: at(back ? 0.75 : 0.25, y), withVelocity: 900, thenHoldForDuration: 0)
        usleep(900_000)
    }
    private func snap(_ name: String) {
        let a = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        a.name = name; a.lifetime = .keepAlways
        add(a)
    }
    private func expect(_ s: String, _ why: String) { XCTAssertTrue(text(s).waitForExistence(timeout: 3), "\(why): expected \(s)") }
    /// The day named in the date tile (the small days in Week At A Glance and the month are buttons, not text).
    private func expectDate(_ s: String, _ why: String) {
        let t = app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@ AND elementType != %d", s, XCUIElement.ElementType.button.rawValue)).firstMatch
        XCTAssertTrue(t.waitForExistence(timeout: 3), "\(why): expected \(s) in the date tile")
    }

    /// Taps an arrow. They leave after four seconds, and a slow Mac can be later than that: then they're called back first.
    private func arrow(_ name: String, from: String, to: String) {
        let day = { (d: String) in self.app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@ AND elementType != %d", d, XCUIElement.ElementType.button.rawValue)).firstMatch }
        for _ in 0..<4 {
            if !app.buttons[name].exists { day(from).tap() }
            if app.buttons[name].waitForExistence(timeout: 2) { app.buttons[name].tap(); usleep(900_000) }
            if day(to).waitForExistence(timeout: 3) { return }
            XCTAssertTrue(day(from).exists, "\(name): neither \(from) nor \(to)")
        }
        XCTFail("\(name): expected \(to)")
    }

    func test1Day() {
        open()
        snap("day-1-open")
        swipe(0.6); expect("Thursday, Tomorrow", "swipe left on lunch"); snap("day-2-thursday")
        swipe(0.6, back: true); expect("Wednesday, Today", "swipe right on lunch")
        swipe(0.3, back: true); expect("Tuesday", "swipe right on breakfast")
        // A short, slow pull goes back to where it was.
        at(0.6, 0.6).press(forDuration: 0.05, thenDragTo: at(0.45, 0.6), withVelocity: 120, thenHoldForDuration: 0.4)
        usleep(900_000); expect("Tuesday", "a short pull stays")
        // The arrows: hidden, shown by a tap on the date, gone again after a while.
        XCTAssertFalse(app.buttons["Next day"].exists && app.buttons["Next day"].isHittable, "arrows should start hidden")
        text("Tuesday").tap()
        XCTAssertTrue(app.buttons["Next day"].waitForExistence(timeout: 2), "arrows after a tap on the date")
        usleep(700_000); snap("day-3-arrows")
        arrow("Next day", from: "Tuesday", to: "Wednesday"); arrow("Previous day", from: "Wednesday", to: "Tuesday")
        sleep(5)
        XCTAssertFalse(app.buttons["Next day"].exists && app.buttons["Next day"].isHittable, "arrows should leave")
        // The logo goes back to today.
        button("Hellgate Hawks").tap(); usleep(900_000); expect("Wednesday, Today", "the logo")
    }

    func test2Picks() {
        open()
        let school = app.buttons["School"].firstMatch, home = app.buttons["Home"].firstMatch
        for _ in 0..<20 where !(school.isHittable && home.isHittable) { sleep(1) }   // a Mac that's far too busy is still playing the opening
        school.tap(); usleep(500_000); XCTAssertTrue(school.isSelected, "School is chosen"); snap("pick-1-school")
        home.tap(); usleep(500_000); XCTAssertTrue(home.isSelected && !school.isSelected, "Home is chosen"); snap("pick-2-home")
        home.tap(); usleep(500_000); XCTAssertFalse(home.isSelected, "tapping again clears it")
        school.tap()
        let heart = button("Favorite:"); heart.tap(); usleep(600_000); XCTAssertTrue(heart.isSelected, "the heart fills")
        snap("pick-3-heart")
    }

    func test3Glance() {
        open()
        let glance = app.staticTexts["Week At A Glance"]
        XCTAssertTrue(glance.exists, "Week At A Glance is on the page")
        if !button("Friday, Dec 11").isHittable { at(0.5, 0.7).press(forDuration: 0.02, thenDragTo: at(0.5, 0.45)); sleep(1) }
        button("Friday, Dec 11").tap(); usleep(900_000); expectDate("Friday, Dec 11", "a tap in Week At A Glance")
        let y = Double(button("Friday, Dec 11").frame.midY / app.windows.firstMatch.frame.height)
        swipe(y); expectDate("Friday, Dec 18", "a swipe on Week At A Glance is a whole week"); snap("glance-1-next-week")
        // January is posted too. One step past the last menu says February isn't posted yet, and that's as far as it goes.
        for d in ["Dec 25", "Jan 1", "Jan 8", "Jan 15", "Jan 22", "Jan 29"] { swipe(y); expectDate("Friday, \(d)", "a week further") }
        swipe(y); expect("February, 2027", "the month after the last menu"); expect("Menu not posted yet", "February has no menus"); snap("glance-2-next-month")
        swipe(y); expect("February, 2027", "nothing after that")
        swipe(y, back: true); expectDate("Monday, Jan 25", "and a week back")
    }

    func test4Week() {
        open(["-hl-plan", "{\"2026-12-07\"=school;\"2026-12-08\"=home;}"])
        app.buttons["Week"].tap(); sleep(1); expect("This week", "Week"); snap("week-1")
        swipe(0.5); expect("Next week", "a swipe in the week"); snap("week-2-next")
        swipe(0.5, back: true); expect("This week", "and back")
        text("Thu, 10").tap(); sleep(1); expect("Thursday, Tomorrow", "a tap on a day opens it")
        app.buttons["Week"].tap(); usleep(900_000)
        app.buttons["Day"].tap(); sleep(1); expect("Thursday, Tomorrow", "back to the same day")
    }

    /// The way back to today in the date tile: there only when away, in the day, the week and the month.
    func test4Today() {
        open()
        let back = app.buttons["Back to Today"]
        let gone = { !back.exists || !back.isHittable }
        XCTAssertTrue(gone(), "not there today")
        swipe(0.6); expect("Thursday, Tomorrow", "a swipe"); XCTAssertTrue(back.isHittable, "there on another day"); snap("today-1-another-day")
        // The date's own area reaches down to the end of its tile, so this measures against the logo's tile next to it.
        let tile = button("Hellgate Hawks").frame
        XCTAssertTrue(back.frame.minY > tile.midY && back.frame.maxY <= tile.maxY + 1, "under the date, in its tile: \(back.frame) in \(tile)")
        text("Thursday, Tomorrow").tap(); usleep(700_000); snap("today-2-with-arrows")
        if app.buttons["Next day"].exists, app.buttons["Next day"].isHittable {
            XCTAssertEqual(back.frame.midX, (app.buttons["Previous day"].frame.minX + app.buttons["Next day"].frame.maxX) / 2, accuracy: 2, "in the middle of the arrows")
        }
        back.tap(); usleep(900_000); expect("Wednesday, Today", "back to today"); XCTAssertTrue(gone(), "and gone again"); snap("today-3-back")
        app.buttons["Week"].tap(); sleep(1); XCTAssertTrue(gone(), "not there this week")
        swipe(0.5); expect("Next week", "a swipe in the week"); snap("today-4-week")
        back.tap(); usleep(900_000); expect("This week", "back to this week"); XCTAssertTrue(app.buttons["Week"].isSelected && gone(), "still the week")
        app.buttons["Month"].tap(); sleep(1); XCTAssertTrue(gone(), "not there on today in the month")
        button("Tuesday, Dec 15").tap(); usleep(900_000); XCTAssertTrue(back.isHittable, "there on another day of the month"); snap("today-5-month")
        back.tap(); usleep(900_000); XCTAssertTrue(gone() && app.buttons["Month"].isSelected && text("Today, Wed Dec 9").exists, "back to today in the month")
        // In the afternoon the app opens on tomorrow, and in the winter break on January 4: it says so.
        for (now, name) in [("2026-12-09-16", "Back to Tomorrow"), ("2026-12-27-10", "Back to Jan 4")] {
            app.launchArguments[1] = now; app.launch()
            XCTAssertTrue(app.staticTexts["Week At A Glance"].waitForExistence(timeout: 40), now); sleep(3)
            swipe(0.6); XCTAssertTrue(app.buttons[name].isHittable, name); snap("today-6-\(name.suffix(5).filter { $0 != " " })")
            app.buttons[name].tap(); usleep(900_000); XCTAssertFalse(app.buttons[name].exists && app.buttons[name].isHittable, "\(name): gone again")
        }
    }

    /// The icon on the home screen, with the app's whole name under it.
    func test9HomeScreen() {
        open()
        XCUIDevice.shared.press(.home); sleep(2)
        let home = XCUIApplication(bundleIdentifier: "com.apple.springboard"), icon = home.icons["Big Sky Lunch"].firstMatch
        for _ in 0..<3 where !icon.isHittable { home.swipeLeft(); sleep(1) }
        XCTAssertTrue(icon.isHittable, "the app is on the home screen"); snap("home-screen")
    }

    /// The very first time: the list, even with one school in it. After that, straight to the menu.
    func test0First() {
        let now = ["-HLNow", "2026-12-09-09"] + site
        app.launchArguments = ["-HLFresh", "YES"] + now
        app.launch()
        XCTAssertTrue(app.staticTexts["Find your school"].waitForExistence(timeout: 40), "a new family sees the list"); sleep(2); snap("home-first-1-list")
        XCTAssertTrue(app.staticTexts["Big Sky Lunch"].exists && !app.buttons["Pick a school"].isEnabled, "the app's name, and nothing picked yet")
        button("Hellgate Hawks, Missoula").tap(); app.buttons["Show menu"].tap()
        XCTAssertTrue(text("Wednesday, Today").waitForExistence(timeout: 15), "its menu opens"); sleep(2); snap("home-first-2-menu")
        app.launchArguments = now
        app.launch()
        XCTAssertTrue(text("Wednesday, Today").waitForExistence(timeout: 40) && !app.staticTexts["Find your school"].exists, "the next time, straight to the menu")
    }

    func test5Month() {
        open(["-hl-plan", "{\"2026-12-07\"=school;\"2026-12-08\"=home;\"2026-12-09\"=school;}"])
        app.buttons["Month"].tap(); sleep(1); expect("December, 2026", "Month"); snap("month-1")
        let meal = { (s: String) in self.app.descendants(matching: .any).matching(NSPredicate(format: "label == %@", s)).firstMatch }
        XCTAssertTrue(meal("Breakfast").exists && meal("Break").exists, "breakfast and break under the month")
        XCTAssertGreaterThan(meal("Breakfast").frame.minY, text("Today, Wed Dec 9").frame.maxY, "under the lunch")
        XCTAssertLessThan(text("Middle school").frame.maxY + 8, app.buttons["Day"].frame.minY, "all of it on screen without scrolling")
        meal("Breakfast").tap(); sleep(1); expectDate("Wednesday", "a tap on breakfast opens the day"); app.buttons["Month"].tap(); sleep(1)
        button("Tuesday, Dec 15").tap(); usleep(900_000); XCTAssertTrue(button("Tuesday, Dec 15").isSelected, "a day in the month"); snap("month-2-tapped")
        button("Friday, Dec 25").tap(); usleep(900_000); XCTAssertFalse(meal("Breakfast").exists, "nothing on a day off"); snap("month-3-day-off")
        swipe(0.4, back: true); expect("November, 2026", "a swipe in the month"); snap("month-4-november")
        swipe(0.4); expect("December, 2026", "and back")
        button("Tuesday, Dec 15").tap(); usleep(900_000)
        text("Tue Dec 15").tap(); sleep(1); expectDate("Tuesday, Dec 15", "a tap on the menu opens the day"); snap("month-5-opened")
    }

    /// The menu screen is only the menu; everything else is in Settings.
    func test6Below() {
        open()
        let chip = app.buttons["Show Breakfast @ Break"], bell = app.switches["Reminder"], bar = app.buttons["Settings"]
        let meal = app.descendants(matching: .any).matching(NSPredicate(format: "label == 'Break'")).firstMatch
        XCTAssertFalse(chip.exists || bell.exists || app.buttons["Choose schools"].exists || app.links["Privacy"].exists, "no settings under the menu")
        XCTAssertFalse(app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Thu, Dec 10'")).firstMatch.exists, "no tile for the next day")
        XCTAssertLessThan(button("Friday, Dec 11").frame.maxY, bar.frame.minY, "the whole day fits above the bar")
        XCTAssertTrue(meal.exists, "break is on the menu")
        bar.tap(); sleep(1); snap("settings-1")
        XCTAssertTrue(bar.isSelected && !app.buttons["Day"].isSelected, "Settings is chosen")
        XCTAssertFalse(text("Wednesday, Today").exists || button("Hellgate Hawks. Go").exists, "nothing of the menu left")
        XCTAssertTrue(app.buttons["Choose schools"].isHittable && chip.isHittable, "Your schools and Meals to show")
        XCTAssertTrue(bell.exists && bell.frame.minY > chip.frame.maxY && bell.frame.minX > app.windows.firstMatch.frame.midX, "the reminder is one long tile under Meals to show")
        swipe(0.75); XCTAssertTrue(bar.isSelected, "a swipe changes nothing here")
        app.swipeUp(); sleep(1); snap("settings-2-end")
        let privacy = app.links["Privacy"].exists ? app.links["Privacy"] : app.buttons["Privacy"]
        XCTAssertTrue(privacy.exists && privacy.frame.maxY <= bar.frame.minY, "the end of Settings clears the bar")
        app.swipeDown(); sleep(1); chip.tap(); usleep(700_000)
        app.buttons["Day"].tap(); sleep(1); expect("Wednesday, Today", "still the same day")
        XCTAssertFalse(meal.exists, "break is off"); snap("settings-3-no-break")
        swipe(0.6); expect("Thursday, Tomorrow", "a swipe on the day")
        bar.tap(); sleep(1); chip.tap(); usleep(700_000); app.buttons["Day"].tap(); sleep(1)
        expect("Thursday, Tomorrow", "Settings keeps the day"); XCTAssertTrue(meal.exists, "break is back")
        app.buttons["Day"].tap(); sleep(1); expect("Wednesday, Today", "Day again: today")
    }

    /// A finger going up the page scrolls it, wherever it starts: on lunch, on breakfast, on a button. (Bigger text, so there's something to scroll.)
    func test6Scroll() {
        open(["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXL"])
        for (y, what) in [(0.6, "lunch"), (0.36, "breakfast"), (0.17, "the logo")] {
            let glance = app.staticTexts["Week At A Glance"], before = glance.frame.minY
            at(0.7, y).press(forDuration: 0.02, thenDragTo: at(0.7, max(0.05, y - 0.3)), withVelocity: 700, thenHoldForDuration: 0); sleep(1)
            XCTAssertLessThan(glance.frame.minY, before - 40, "scrolls from \(what)")
            XCTAssertTrue(text("Wednesday, Today").exists, "and stays on the same day")
            if what == "lunch" { snap("scroll-1"); XCTAssertLessThan(button("Friday, Dec 11").frame.maxY, app.buttons["Day"].frame.minY, "the end of the page clears the bar") }
            app.swipeDown(); sleep(1)
        }
        // To Settings in the middle of the opening, and back: nothing of the opening stays behind.
        app.launchArguments += ["-HLScreen", "settings", "-HLDelay", "1.2"]
        app.launch(); XCTAssertTrue(app.buttons["Choose schools"].waitForExistence(timeout: 40), "Settings during the opening"); sleep(3); snap("scroll-2-settings")
        app.buttons["Day"].tap(); sleep(1); XCTAssertTrue(button("Hellgate Hawks. Go").isHittable, "the logo is in its tile"); snap("scroll-3-day")
    }

    /// The reminder and its time, on the phone's real date (the log says what the phone was told: HLRemind).
    func testReminder() {
        app.launchArguments = ["-HLFresh", "YES", "-hl-schools", "(hellgate)", "-hl-likes-hint", "YES"] + site
        app.launch()
        XCTAssertTrue(app.buttons["Settings"].waitForExistence(timeout: 40), "the app didn't open"); sleep(4)
        app.buttons["Settings"].tap(); sleep(1)
        let bell = app.switches["Reminder"], picker = app.datePickers.firstMatch
        XCTAssertFalse(picker.exists, "no time while it's off"); expect("7:30 PM, school nights", "the time it starts with"); snap("settings-r1-off")
        bell.tap()
        let ask = XCUIApplication(bundleIdentifier: "com.apple.springboard").buttons["Allow"]
        XCTAssertTrue(ask.waitForExistence(timeout: 10), "the phone asks"); ask.tap(); sleep(2)
        expect("Done. 7:30 PM on school nights.", "turned on"); XCTAssertTrue(picker.exists, "the time shows"); snap("settings-r2-on")
        let pick = { (h: String, m: String, half: String, name: String) in
            picker.tap(); sleep(1)
            if self.app.pickerWheels.count < 3 { picker.buttons.firstMatch.tap(); sleep(1) }
            self.app.pickerWheels.element(boundBy: 0).adjust(toPickerWheelValue: h)
            self.app.pickerWheels.element(boundBy: 1).adjust(toPickerWheelValue: m)
            self.app.pickerWheels.element(boundBy: 2).adjust(toPickerWheelValue: half)
            sleep(1); self.snap(name)
            self.at(0.5, 0.84).tap(); sleep(2)   // between Privacy and the bar
            XCTAssertEqual(self.app.pickerWheels.count, 0, "a tap beside the wheel closes it")
        }
        pick("6", "45", "AM", "settings-r3-wheel"); expect("Done. 6:45 AM on school days.", "a morning time"); snap("settings-r4-morning")
        pick("8", "15", "PM", "settings-r5-wheel"); expect("Done. 8:15 PM on school nights.", "an evening time"); snap("settings-r6-evening")
        // A tap on the wheel's own numbers brings up the keyboard: the bar at the bottom stays where it was.
        let bar = app.buttons["Settings"].frame
        picker.tap(); sleep(1)
        if app.pickerWheels.count < 3 { picker.buttons.firstMatch.tap(); sleep(1) }
        app.pickerWheels.element(boundBy: 0).tap(); sleep(2); snap("settings-r6-typing")
        XCTAssertEqual(app.buttons["Settings"].frame.minY, bar.minY, accuracy: 1, "the bar moved for the keyboard")
        app.terminate()
        app.launchArguments = site; app.launch(); XCTAssertTrue(app.buttons["Settings"].waitForExistence(timeout: 40)); sleep(4)
        app.buttons["Settings"].tap(); sleep(1); expect("8:15 PM, school nights", "still there after opening it again")
        bell.tap(); sleep(1); expect("Reminder off.", "turned off"); XCTAssertFalse(picker.exists, "the time goes away"); snap("settings-r7-off")
    }

    func test7DaysOff() {
        app.launchArguments = ["-HLNow", "2026-12-24-09", "-hl-likes-hint", "NO", "-hl-likes", "()", "-hl-plan", "{}"] + site
        app.launch(); sleep(8); expect("Monday", "the first day after the break"); snap("off-1-break")
        app.buttons["Week"].tap(); sleep(1); snap("off-2-week")
        app.buttons["Month"].tap(); sleep(1); snap("off-3-month")
        // The afternoon of the last day with a menu: the next one isn't posted yet.
        app.launchArguments[1] = "2027-01-29-15"
        app.launch(); sleep(8); expect("Menu not posted", "February"); snap("off-4-february")
    }

    func test8BigText() {
        open(["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXL", "-hl-plan", "{\"2026-12-07\"=school;\"2026-12-08\"=home;}"])
        snap("big-1-day")
        app.buttons["Week"].tap(); sleep(1); snap("big-2-week")
        app.buttons["Month"].tap(); sleep(1); snap("big-3-month")
        app.buttons["Settings"].tap(); sleep(1); snap("big-4-settings")
    }

    /// Several schools (made-up ones, from tools/try-it.mjs on the same Mac): the list, the limit, switching, taking one out.
    private func schools(_ extra: [String]) {
        app.launchArguments = ["-HLNow", "2026-12-09-09", "-HLSite", "http://localhost:8791/"] + extra
        app.launch()
    }
    /// Taps a school in the list, pulling the list up first when it's behind the button at the bottom or further down.
    private func pick(_ s: String) {
        let b = button(s)
        for _ in 0..<12 where !b.exists || b.frame.midY > app.windows.firstMatch.frame.height * 0.8 {
            at(0.5, 0.7).press(forDuration: 0.05, thenDragTo: at(0.5, 0.5), withVelocity: 500, thenHoldForDuration: 0.2); usleep(400_000)
        }
        b.tap()
    }
    /// Taps a field until the keyboard is there: on a busy Mac it comes late.
    private func write(in q: XCUIElement) {
        for _ in 0..<4 { q.tap(); if app.keyboards.firstMatch.waitForExistence(timeout: 8) { return } }
    }
    /// The school's logo is in its tile in the list: the right end of the tile isn't one color.
    private func logoIn(_ s: String) -> Bool {
        guard let cg = button(s).screenshot().image.cgImage,
              let part = cg.cropping(to: CGRect(x: cg.width * 70 / 100, y: cg.height * 25 / 100, width: cg.width * 25 / 100, height: cg.height * 50 / 100)) else { return false }
        let w = 40, h = 40
        var dots = [UInt8](repeating: 0, count: w * h * 4)
        guard let c = CGContext(data: &dots, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return false }
        c.draw(part, in: CGRect(x: 0, y: 0, width: w, height: h))
        let other = (0..<w * h).filter { i in (0..<3).contains { abs(Int(dots[i * 4 + $0]) - Int(dots[$0])) > 40 } }.count
        return other > w * h / 20
    }
    private func expectLogos(_ names: [String], within seconds: Int) {
        for _ in 0..<seconds { if names.allSatisfy(logoIn) { return }; sleep(1) }
        for s in names { XCTAssertTrue(logoIn(s), "\(s)'s logo is in the list after \(seconds) s") }
    }
    func testSchools1Pick() {
        schools(["-HLFresh", "YES"])
        XCTAssertTrue(app.staticTexts["Find your school"].waitForExistence(timeout: 40), "a new family sees the list")
        sleep(2); snap("schools-01-list")
        XCTAssertFalse(app.buttons["Close"].exists, "nothing to go back to yet")
        XCTAssertFalse(app.buttons["Pick a school"].isEnabled, "nothing picked yet")
        let q = app.textFields["School or town"]
        write(in: q); q.typeText("billings"); sleep(1)
        XCTAssertTrue(button("River Bend School, Billings").exists && !button("Hellgate Hawks, Missoula").exists, "search by town"); snap("schools-02-search")
        q.typeText("zz\n"); sleep(1); XCTAssertTrue(app.staticTexts["No school found"].exists, "nothing found")
        write(in: q); q.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 10) + "\n"); sleep(1)
        pick("River Bend School, Billings"); XCTAssertTrue(app.buttons["Show menu"].isEnabled, "one picked"); snap("schools-03-one")
        app.buttons["Show menu"].tap()
        for i in 0..<8 { snap("schools-04-grow-\(i)") }
        XCTAssertTrue(text("Wednesday, Today").waitForExistence(timeout: 10), "its menu opens")
        let own = app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH 'Beef Taco' OR label BEGINSWITH 'Chicken Alfredo' OR label BEGINSWITH 'Grilled Cheese'")).firstMatch
        XCTAssertTrue(own.waitForExistence(timeout: 20), "its own lunch"); sleep(1); snap("schools-05-river")
        // Two more: three is the most.
        app.buttons["Settings"].tap(); sleep(1); snap("schools-06-yours")
        XCTAssertTrue(app.buttons["Show Breakfast"].exists && !app.buttons["Show Breakfast @ Break"].exists, "it serves no break")
        app.buttons["Choose schools"].tap(); sleep(1); XCTAssertTrue(app.buttons["Close"].exists, "Close")
        pick("Hellgate Hawks, Missoula"); pick("Pine Ridge Bears, Butte"); sleep(1)
        XCTAssertTrue(app.staticTexts["Uncheck one to pick another."].exists && !button("Cedar Creek").isEnabled, "three is the most"); snap("schools-07-three")
        app.buttons["Show 3 schools"].tap(); sleep(2); snap("schools-08-three-yours")
        XCTAssertTrue(button("Your school: Pine Ridge Bears").exists && app.buttons["Settings"].isSelected, "still in Settings, with all three")
        app.buttons["Day"].tap(); sleep(1); snap("schools-08b-bar")
        XCTAssertTrue(app.buttons["River Bend School"].isSelected && app.buttons["Pine Ridge Bears"].exists, "the bar")
        app.buttons["Pine Ridge Bears"].tap(); sleep(2); snap("schools-09-pine")
        XCTAssertTrue(app.buttons["Pine Ridge Bears"].isSelected && text("Grades 5 to 8").exists, "Pine Ridge's own words")
        app.buttons["Week"].tap(); sleep(1); snap("schools-10-week")
        app.buttons["Hellgate Hawks"].tap(); sleep(2); expect("This week", "switching keeps the week"); snap("schools-11-week-hellgate")
        app.buttons["Month"].tap(); sleep(1); app.buttons["River Bend School"].tap(); sleep(2); expect("December, 2026", "and the month"); snap("schools-12-month-river")
        // Opened again: straight to the last school, in its color.
        schools([]); usleep(900_000); snap("schools-13-again"); sleep(4)
        XCTAssertTrue(app.buttons["River Bend School"].isSelected, "opens on the last school"); snap("schools-14-open")
    }
    func testSchools2Hellgate() {
        // A family from before there were several schools: straight to Hellgate, without the list.
        app.launchArguments = ["-HLNow", "2026-12-09-09", "-HLFresh", "YES", "-hl-likes-hint", "YES", "-HLSite", "http://localhost:8791/"]
        app.launch()
        XCTAssertTrue(text("Wednesday, Today").waitForExistence(timeout: 40), "the menu opens"); sleep(3)
        XCTAssertTrue(button("Hellgate Hawks. Go").exists && !app.staticTexts["Find your school"].exists, "Hellgate, without a list")
        app.buttons["Settings"].tap(); sleep(1); app.buttons["Choose schools"].tap(); sleep(1); snap("schools-20-list")
        pick("Hellgate Hawks, Missoula"); pick("Cedar Creek"); sleep(1)
        app.buttons["Show menu"].tap(); sleep(5); snap("schools-21-cedar")
        XCTAssertTrue(button("Cedar Creek Elementary. Go").exists, "opens the other one, on its menu"); XCTAssertTrue(app.buttons["Day"].isSelected, "not in Settings"); expect("Menu not posted", "nothing posted yet")
    }

    /// Something happens in the pretend menu planner (tools/pretend-planner.mjs, on the same Mac).
    private func planner(_ json: String) {
        var r = URLRequest(url: URL(string: "http://localhost:8793/pretend")!)
        r.httpMethod = "POST"; r.httpBody = Data(json.utf8)
        let done = expectation(description: "the pretend planner")
        URLSession.shared.dataTask(with: r) { _, resp, e in
            XCTAssertEqual((resp as? HTTPURLResponse)?.statusCode, 204, "the pretend planner didn't answer: \(String(describing: e))"); done.fulfill()
        }.resume()
        wait(for: [done], timeout: 15)
    }
    private func lunch(_ food: String) {
        let days = [7, 8, 9, 10, 11, 14, 15, 16, 17, 18].map { String(format: "\"2026-12-%02d\":[\"%@\",\"Rice\"]", $0, food) }.joined(separator: ",")
        planner("{\"publish\":[\"river-bend\",\"lunch\",\"2026-12\",{\(days)}]}")
    }
    private func away() { XCUIDevice.shared.press(.home); sleep(7); app.activate() }
    private func pull() { at(0.5, 0.2).press(forDuration: 0.05, thenDragTo: at(0.5, 0.85), withVelocity: 600, thenHoldForDuration: 0.2) }
    /// The menu planner: a month published while the app is in the background, pulling down, no connection, a school that leaves.
    func testSchools3Planner() {
        lunch("Beef Taco")
        schools(["-HLFresh", "YES"])
        XCTAssertTrue(app.staticTexts["Find your school"].waitForExistence(timeout: 40)); sleep(2)
        pick("River Bend School"); pick("Pine Ridge Bears"); app.buttons["Show 2 schools"].tap()
        XCTAssertTrue(text("Beef Taco").waitForExistence(timeout: 15), "the published lunch"); sleep(2)
        lunch("Fresh Ravioli"); away()
        XCTAssertTrue(text("Fresh Ravioli").waitForExistence(timeout: 12), "a month published while the app was away"); snap("planner-1-back")
        lunch("Veggie Wrap"); pull()
        XCTAssertTrue(text("Veggie Wrap").waitForExistence(timeout: 12), "pulled down"); sleep(1); snap("planner-2-pulled")
        app.buttons["Month"].tap(); sleep(1); swipe(0.4); expect("January, 2027", "next month"); swipe(0.4)
        expect("February, 2027", "the month after"); expect("Menu not posted", "February has no menus"); snap("planner-3-not-posted")
        app.buttons["Day"].tap(); sleep(1); button("River Bend School. Go").tap(); sleep(1)
        // No connection: what the phone saved, also after starting again.
        planner("{\"site\":false}")
        schools(["-HLStay", "20"]); XCTAssertTrue(text("Veggie Wrap").waitForExistence(timeout: 40), "no connection: the saved menu"); sleep(3)
        XCTAssertTrue(app.buttons["Pine Ridge Bears"].exists && !app.staticTexts["Find your school"].exists, "no connection isn't gone")
        pull(); XCTAssertTrue(text("Couldn't check").waitForExistence(timeout: 12), "pulled down without a connection"); snap("planner-4-offline")
        planner("{\"site\":true}")
        planner("{\"hide\":\"pine-ridge\"}"); away()
        XCTAssertTrue(text("Pine Ridge Bears isn't in the app right now").waitForExistence(timeout: 15), "a school that left, kindly"); sleep(1); snap("planner-5-gone")
        XCTAssertFalse(button("Pine Ridge Bears, Butte").exists, "it's not in the list")
        app.buttons["Close"].tap(); sleep(1); XCTAssertTrue(text("Veggie Wrap").exists, "the other school stays"); snap("planner-6-other")
        planner("{\"hide\":\"river-bend\"}"); away()
        XCTAssertTrue(app.staticTexts["Find your school"].waitForExistence(timeout: 15) && !app.buttons["Close"].exists, "its only school left: the list"); sleep(1); snap("planner-7-none")
        // Every school's app is off, also after starting again; then one is turned on.
        let none = app.staticTexts.matching(NSPredicate(format: "label ENDSWITH 'in the app right now. Please check back later.'")).firstMatch
        for s in ["hellgate", "cedar-creek"] { planner("{\"hide\":\"\(s)\"}") }
        away(); XCTAssertTrue(none.waitForExistence(timeout: 15), "no school at all"); sleep(1); snap("planner-8-no-schools")
        schools([]); XCTAssertTrue(none.waitForExistence(timeout: 40), "still none after starting again")
        XCTAssertFalse(text("Veggie Wrap").exists || app.buttons["Pick a school"].exists, "no menu, and nothing to pick")
        planner("{\"show\":\"river-bend\"}"); away()
        XCTAssertTrue(text("Veggie Wrap").waitForExistence(timeout: 15), "turned on again: back to its menu"); sleep(1); snap("planner-9-back")
    }

    /// A long list: by name, by town, a search with its Clear button, and the family's own schools on top.
    func testSchools4Sort() {
        planner("{\"more\":true}")
        schools(["-HLFresh", "YES"])
        XCTAssertTrue(app.staticTexts["Find your school"].waitForExistence(timeout: 40), "a new family sees the list"); sleep(1); snap("schools-29-first")
        expectLogos(["Aspen Grove", "Blue Heron", "Cedar Creek"], within: 25); snap("schools-30-name")
        let above = { (a: String, b: String) in self.button(a).exists && self.button(b).exists && self.button(a).frame.minY < self.button(b).frame.minY }
        XCTAssertTrue(app.buttons["Sort by name"].isSelected && above("Aspen Grove", "Blue Heron"), "by name")
        app.buttons["Sort by town"].tap(); sleep(1); expectLogos(["River Bend", "Sagebrush"], within: 15); snap("schools-31-town")
        XCTAssertTrue(app.buttons["Sort by town"].isSelected && app.staticTexts["Billings"].exists && app.staticTexts["Bozeman"].exists, "a heading for each town")
        XCTAssertTrue(above("River Bend", "Sagebrush") && above("Sagebrush", "Aspen Grove"), "Billings before Bozeman")
        let q = app.textFields["School or town"]
        write(in: q); q.typeText("missoula"); sleep(1); snap("schools-32-search")
        XCTAssertTrue(app.staticTexts["Missoula"].exists && button("Blue Heron").exists && !button("River Bend").exists, "one town")
        XCTAssertTrue(button("Blue Heron").isHittable && button("Elk Meadow").isHittable && !app.buttons["Pick a school"].exists, "two schools to see above the keyboard")
        app.buttons["Clear the search"].tap(); sleep(1)
        XCTAssertTrue(button("River Bend").exists && !app.buttons["Clear the search"].exists, "cleared"); snap("schools-32b-cleared")
        q.typeText("trout"); sleep(1); button("Trout Run").tap(); sleep(1)
        XCTAssertTrue(app.buttons["Show menu"].isHittable && app.keyboards.count == 0, "a tap on a school puts the keyboard away"); snap("schools-32c-picked")
        app.buttons["Clear the search"].tap(); sleep(1); q.typeText("river\n"); sleep(1); button("River Bend").tap()
        app.buttons["Show 2 schools"].tap(); sleep(6)
        app.buttons["Settings"].tap(); sleep(1); app.buttons["Choose schools"].tap(); sleep(1); snap("schools-33-yours")
        XCTAssertTrue(app.staticTexts["Your schools"].exists && app.staticTexts["More schools"].exists && above("River Bend", "Trout Run") && above("Trout Run", "Aspen Grove"), "this family's schools on top")
    }

    /// Changing screens at any moment of the opening must never leave half of the old one behind.
    private func race(_ delays: [Double]) {
        var stuck: [Double] = []
        // Another app first, to tell a slow Mac from a slow app.
        let other = XCUIApplication(bundleIdentifier: "com.apple.Preferences"), t0 = Date()
        other.launch()
        print(String(format: "HLCheck.swift: launch of Settings took %.1f s", Date().timeIntervalSince(t0)))
        other.terminate()
        for d in delays {
            app.launchArguments = ["-HLNow", "2026-12-09-09", "-hl-likes-hint", "YES", "-hl-likes", "()", "-hl-plan", "{}", "-HLScreen", "week", "-HLDelay", String(d)] + site
            let start = Date()
            app.launch()
            print(String(format: "HLCheck.swift: launch %.2f took %.1f s", d, Date().timeIntervalSince(start)))
            _ = text("This week").waitForExistence(timeout: 12)
            usleep(1_300_000)
            // A slow Mac may still be finishing the switch, so look again for a while: what's stuck stays wrong.
            var wrong = [String]()
            let t = Date()
            repeat {
                wrong = []
                if !text("This week").exists { wrong.append("no title") }
                if !app.buttons["Week"].isSelected { wrong.append("Week isn't chosen") }
                if app.staticTexts["Week At A Glance"].exists { wrong.append("the day is still there") }
                if !text("Mon, 7").exists { wrong.append("no Monday") }
                if wrong.isEmpty { break }
                print("HLCheck.swift: race \(d): \(wrong.joined(separator: ", ")) after \(Date().timeIntervalSince(t)) s")
                usleep(300_000)
            } while Date().timeIntervalSince(t) < 5
            if !wrong.isEmpty { stuck.append(d); snap("race-stuck-\(Int(d * 100))") }
        }
        XCTAssertEqual(stuck, [], "stuck after these delays")
    }
    /// The first swipe after opening, over and over: it must always count, also on a busy phone.
    func test9FirstSwipe() {
        var lost: [Int] = []
        for i in 1...8 {
            open()
            swipe(0.6)
            let ok = text("Thursday, Tomorrow").waitForExistence(timeout: 3)
            print("HLCheck.swift: race first swipe \(i) \(ok ? "counted" : "LOST")")
            if !ok { lost.append(i); snap("day-lost-\(i)") }
        }
        XCTAssertTrue(lost.isEmpty, "first swipes lost: \(lost)")
    }

    /// A phone that is busy during the whole swipe still goes on by one day, and only one.
    func test9BusySwipe() {
        open(["-HLBusy", "0.7"])
        swipe(0.6); expectDate("Thursday", "a swipe on a busy phone"); snap("day-busy-1")
        swipe(0.6); expectDate("Friday", "and one more")
        swipe(0.6, back: true); expectDate("Thursday", "and back"); snap("day-busy-2")
        for _ in 0..<3 { swipe(0.6); expectDate("Friday", "again"); swipe(0.6, back: true); expectDate("Thursday", "and back again") }
        // Up and down is still scrolling, and a short pull still stays.
        at(0.5, 0.75).press(forDuration: 0.02, thenDragTo: at(0.5, 0.45), withVelocity: 900, thenHoldForDuration: 0); usleep(900_000)
        at(0.5, 0.45).press(forDuration: 0.02, thenDragTo: at(0.5, 0.8), withVelocity: 900, thenHoldForDuration: 0); usleep(900_000)
        expectDate("Thursday", "scrolling keeps the day")
        at(0.6, 0.6).press(forDuration: 0.05, thenDragTo: at(0.45, 0.6), withVelocity: 120, thenHoldForDuration: 0.4); usleep(900_000)
        expectDate("Thursday", "a short pull stays")
    }

    func test9RaceA() { race(stride(from: 0.0, to: 1.4, by: 0.1).map { $0 }) }
    func test9RaceB() { race([1.4, 1.5, 1.6, 1.7, 1.75, 1.8, 1.83, 1.86, 1.89, 1.92, 1.95, 2.0, 2.1, 2.3]) }
}
