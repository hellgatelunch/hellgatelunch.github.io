// Hawks Lunch for iPhone. Reads the same menu.json as the website (hawkslunch.netlify.app), keeps
// favorites and School/Home picks on the phone, and schedules the 7:30 PM reminder as local
// notifications (no server, no push address). The widgets live in ../HawksLunchWidget.
import BackgroundTasks
import SwiftUI
import UserNotifications
import WidgetKit

@main
struct HawksLunchApp: App {
    @StateObject private var model = AppModel()
    @Environment(\.scenePhase) private var phase

    var body: some Scene {
        WindowGroup {
            ContentView()
                .environmentObject(model)
                .task { await model.refresh() }
        }
        .onChange(of: phase) { p in
            if p == .active { Task { await model.refreshIfStale() } }
            if p == .background { Reminders.scheduleBackgroundRefresh() }
        }
        // While the app is closed: fetch the latest menu now and then, so the reminders and widgets keep going.
        .backgroundTask(.appRefresh(Reminders.taskID)) {
            let menu = (try? await MenuLoader.fetch()) ?? MenuLoader.cached()
            await Reminders.update(menu: menu, on: UserDefaults.standard.bool(forKey: Keys.reminder))
            WidgetCenter.shared.reloadAllTimelines()
            Reminders.scheduleBackgroundRefresh()
        }
    }
}

/// Saved settings (on this phone only; the same names as the website's).
enum Keys {
    static let likes = "hl-likes"        // ["lunch|cheeseburger", ...]
    static let plan = "hl-plan"          // {"2026-12-08": "school" | "home"}
    static let meals = "hl-meals"        // {"breakfast": true, "break": true, "lunch": true}
    static let hint = "hl-likes-hint"
    static let reminder = "hl-reminder-on"
}

@MainActor
final class AppModel: ObservableObject {
    @Published private(set) var menu: LunchMenu?
    @Published private(set) var loadFailed = false
    @Published private(set) var loading = false
    @Published private(set) var now = School.now()
    @Published private(set) var likes: Set<String>
    @Published private(set) var plan: [String: String]
    @Published private(set) var show: [MealID: Bool]
    @Published private(set) var hintDone: Bool
    @Published private(set) var reminderOn: Bool
    @Published var reminderNote: String?

    private let defaults = UserDefaults.standard
    private var lastFetch: Date?
    var opening = true                               // the logo is still on its way to its tile

    init() {
        let d = UserDefaults.standard
        likes = Set(d.stringArray(forKey: Keys.likes) ?? [])
        plan = (d.dictionary(forKey: Keys.plan) as? [String: String]) ?? [:]
        let saved = (d.dictionary(forKey: Keys.meals) as? [String: Bool]) ?? [:]
        show = Dictionary(uniqueKeysWithValues: MealID.allCases.map { ($0, saved[$0.rawValue] ?? true) })
        hintDone = d.bool(forKey: Keys.hint)
        reminderOn = d.bool(forKey: Keys.reminder)
        menu = MenuLoader.cached()
        prunePlan()
    }

    // MARK: Menu

    var pick: LunchMenu.Pick? { menu?.pick(now) }

    func refresh() async {
        loading = true
        now = School.now()
        do {
            let fresh = try await MenuLoader.fetch()
            // Every tile is drawn again for a new menu, so that waits until the logo has landed.
            for _ in 0..<80 where opening && menu != nil { try? await Task.sleep(nanoseconds: 50_000_000) }
            menu = fresh
            loadFailed = false
            lastFetch = Date()
        } catch {
            if menu == nil { loadFailed = true }
        }
        loading = false
        WidgetCenter.shared.reloadAllTimelines()
        await Reminders.update(menu: menu, on: reminderOn)
    }

    /// Back in the app: recompute the day, and fetch again if it's been a while.
    func refreshIfStale() async {
        let n = School.now()
        if School.key(n.day) != School.key(now.day) || n.hour != now.hour { now = n }
        if !loading && lastFetch.map({ Date().timeIntervalSince($0) > 30 * 60 }) ?? true { await refresh() }
    }

    // MARK: Favorites and School/Home

    private func foodKey(_ meal: MealID, _ s: String) -> String {
        meal.rawValue + "|" + s.lowercased().split(whereSeparator: \.isWhitespace).joined(separator: " ")
    }
    func isFav(_ meal: MealID, _ s: String) -> Bool { likes.contains(foodKey(meal, s)) }
    func toggleFav(_ meal: MealID, _ s: String) {
        let k = foodKey(meal, s)
        if likes.contains(k) { likes.remove(k) } else { likes.insert(k) }
        defaults.set(Array(likes).sorted(), forKey: Keys.likes)
        dismissHint()
    }

    func planFor(_ d: Date) -> String? { plan[School.key(d)] }
    func setPlan(_ d: Date, _ v: String) {
        let k = School.key(d)
        if plan[k] == v { plan[k] = nil } else { plan[k] = v }   // tapping the chosen one again clears it
        defaults.set(plan, forKey: Keys.plan)
        dismissHint()
    }
    /// Forget choices older than about three months.
    private func prunePlan() {
        let cut = School.key(School.add(now.day, -90))
        let kept = plan.filter { $0.key >= cut && ($0.value == "school" || $0.value == "home") }
        if kept.count != plan.count { plan = kept; defaults.set(plan, forKey: Keys.plan) }
    }

    func dismissHint() {
        guard !hintDone else { return }
        hintDone = true
        defaults.set(true, forKey: Keys.hint)
    }

    // MARK: Which meals to show

    func toggleMeal(_ id: MealID) {
        show[id] = !(show[id] ?? true)
        if !show.values.contains(true) { show[id] = true }   // keep at least one
        defaults.set(Dictionary(uniqueKeysWithValues: show.map { ($0.key.rawValue, $0.value) }), forKey: Keys.meals)
    }

    // MARK: Evening reminder

    func turnReminderOn() async {
        let granted = await Reminders.requestPermission()
        if !granted {
            reminderNote = await Reminders.isDenied()
                ? "Notifications are off for Hawks Lunch. Turn them on in Settings › Hawks Lunch › Notifications."
                : "No problem. Turn it on any time."
            return
        }
        reminderOn = true
        defaults.set(true, forKey: Keys.reminder)
        await Reminders.update(menu: menu, on: true)
        reminderNote = "Done. 7:30 PM on school nights."
    }

    func turnReminderOff() async {
        reminderOn = false
        defaults.set(false, forKey: Keys.reminder)
        await Reminders.update(menu: menu, on: false)
        reminderNote = "Reminder off."
    }
}

/// The 7:30 PM reminder, scheduled on the phone from the menu: one notification for each school
/// night ahead that the menu covers. Rescheduled whenever the menu is fetched.
enum Reminders {
    static let taskID = "com.l33dot.hawkslunch.refresh"
    private static let prefix = "hl-evening-"

    static func requestPermission() async -> Bool {
        (try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound])) ?? false
    }

    static func isDenied() async -> Bool {
        await UNUserNotificationCenter.current().notificationSettings().authorizationStatus == .denied
    }

    static func update(menu: LunchMenu?, on: Bool) async {
        let center = UNUserNotificationCenter.current()
        let old = await center.pendingNotificationRequests().map(\.identifier).filter { $0.hasPrefix(prefix) }
        center.removePendingNotificationRequests(withIdentifiers: old)
        guard on, let menu else { return }
        let status = await center.notificationSettings().authorizationStatus
        guard status == .authorized || status == .provisional else { return }
        let today = School.now().day
        var count = 0
        for i in 0..<45 where count < 40 {
            let evening = School.add(today, i)
            guard let msg = menu.reminder(for: School.add(evening, 1)) else { continue }
            let fire = School.at(evening, hour: 19, minute: 30)
            let wait = fire.timeIntervalSinceNow
            guard wait > 60 else { continue }
            let content = UNMutableNotificationContent()
            content.title = msg.title
            content.body = msg.body
            content.sound = .default
            let req = UNNotificationRequest(identifier: prefix + School.key(evening), content: content,
                                            trigger: UNTimeIntervalNotificationTrigger(timeInterval: wait, repeats: false))
            try? await center.add(req)
            count += 1
        }
    }

    static func scheduleBackgroundRefresh() {
        let req = BGAppRefreshTaskRequest(identifier: taskID)
        req.earliestBeginDate = Date(timeIntervalSinceNow: 6 * 3600)
        try? BGTaskScheduler.shared.submit(req)
    }
}
