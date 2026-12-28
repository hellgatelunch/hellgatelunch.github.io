// The lunch menu app for iPhone. Reads the same school list and menus as the website (bigskylunch.com), keeps
// the family's schools, favorites and School/Home picks on the phone, and schedules the lunch reminder as local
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
            if p == .active { Task { await model.comeBack() } }
            if p == .background { Reminders.scheduleBackgroundRefresh() }
        }
        // While the app is closed: fetch the latest menu now and then, so the reminders and widgets keep going.
        .backgroundTask(.appRefresh(Reminders.taskID)) {
            _ = try? await SchoolList.fetch()
            var menus: [Reminders.Source] = []
            for s in Family.schools(in: SchoolList.cached() ?? [.hellgate]) {
                if let menu = (try? await MenuLoader.fetch(s)) ?? MenuLoader.cached(s) { menus.append((s, menu)) }
            }
            await Reminders.update(menus, on: UserDefaults.standard.bool(forKey: Keys.reminder))
            WidgetCenter.shared.reloadAllTimelines()
            Reminders.scheduleBackgroundRefresh()
        }
    }
}

/// Saved settings (on this phone only; the same names as the website's). Likes, plan and meals are kept per school:
/// Hellgate's under these names, any other school's with "@" and the school's id behind it.
enum Keys {
    static let schools = "hl-schools"    // ["hellgate", ...]
    static let school = "hl-school"      // the one on screen
    static let likes = "hl-likes"        // ["lunch|cheeseburger", ...]
    static let plan = "hl-plan"          // {"2026-12-08": "school" | "home"}
    static let meals = "hl-meals"        // {"breakfast": true, "break": true, "lunch": true}
    static let names = "hl-names"        // {"pine-ridge": "Pine Ridge Bears"}: the picked ones, to say which one is gone
    static let gone = "hl-gone"          // the ones the family was told about
    static let hint = "hl-likes-hint"
    static let reminder = "hl-reminder-on"
    static let reminderAt = "hl-reminder-at"   // minutes after midnight
    static func own(_ key: String, _ s: SchoolInfo) -> String { s.isFirst ? key : key + "@" + s.id }
}

/// The schools this family picked.
enum Family {
    /// Without any that are switched off now. Empty: nobody has picked yet.
    static func schools(in list: [SchoolInfo]) -> [SchoolInfo] {
        let d = UserDefaults.standard, saved = d.stringArray(forKey: Keys.schools)
        var mine: [SchoolInfo] = []
        for id in saved ?? [] where mine.count < SchoolInfo.most && !mine.contains(where: { $0.id == id }) {
            if let s = list.first(where: { $0.id == id }) { mine.append(s) }
        }
        // Hellgate's families from before there were several schools: nothing to pick. Everyone else picks, even from one.
        if mine.isEmpty, saved == nil, usedBefore, let s = list.first(where: \.isFirst) { mine = [s] }
        return mine
    }
    static func save(_ mine: [SchoolInfo]) { UserDefaults.standard.set(mine.map(\.id), forKey: Keys.schools); keepNames(mine) }
    static func keepNames(_ mine: [SchoolInfo]) {
        let d = UserDefaults.standard
        var names = (d.dictionary(forKey: Keys.names) as? [String: String]) ?? [:]
        for s in mine { names[s.id] = s.name }
        d.set(names, forKey: Keys.names)
    }
    /// The schools this family picked that aren't in the app any more, in a sentence. Said once while there are others to
    /// show; always when it was the only one. Only from a list the server really sent: no connection is not "gone".
    static func goneNote(_ list: [SchoolInfo], always: Bool) -> String? {
        let d = UserDefaults.standard, told = d.stringArray(forKey: Keys.gone) ?? []
        let gone = (d.stringArray(forKey: Keys.schools) ?? []).filter { id in !list.contains { $0.id == id } }
        d.set(gone, forKey: Keys.gone)
        guard !gone.isEmpty, always || !gone.allSatisfy(told.contains) else { return nil }
        let names = (d.dictionary(forKey: Keys.names) as? [String: String]) ?? [:], who = gone.map { names[$0] ?? "Your school" }
        let start = who.count > 1 ? who.dropLast().joined(separator: ", ") + " and \(who[who.count - 1]) aren't" : "\(who[0]) isn't"
        return start + " in the app right now. " + (list.isEmpty ? "Please check back later." : "You can pick another school, or check back later.")
    }

    private static var usedBefore: Bool {
        let d = UserDefaults.standard
        return [Keys.likes, Keys.plan, Keys.meals, Keys.hint, Keys.reminder].contains { d.object(forKey: $0) != nil } || MenuLoader.cached(.hellgate) != nil
    }
}

@MainActor
final class AppModel: ObservableObject {
    @Published private(set) var schools: [SchoolInfo]       // every school that is on
    @Published private(set) var mine: [SchoolInfo]          // the ones this family picked (none: not decided yet)
    @Published private(set) var school: SchoolInfo { didSet { Theme.school = school } }   // the one on screen
    @Published var picking = false { didSet { if !picking { gone = nil } } }   // the school list is open
    @Published private(set) var gone: String?               // said above it: a school this family picked has left the app
    @Published private(set) var offline = false             // pulled down, but the server couldn't be reached
    @Published private(set) var menu: LunchMenu?
    @Published private(set) var loadFailed = false
    @Published private(set) var loading = false
    @Published private(set) var now = School.now()
    @Published private(set) var likes: Set<String>
    @Published private(set) var plan: [String: String]
    @Published private(set) var show: [MealID: Bool]
    @Published private(set) var hintDone: Bool
    @Published private(set) var reminderOn: Bool
    @Published private(set) var reminderAt = Reminders.at
    @Published var reminderNote: String?

    private let defaults = UserDefaults.standard
    private var menus: [String: LunchMenu] = [:]            // each school's, by id
    private var fetched: [String: Date] = [:]
    private var settling: Task<Void, Never>?
    private var asked = Date.distantPast                    // when the app last looked for new menus
    private(set) var ready: Bool                            // it's clear which school to open with, or that there's one to pick
    private(set) var round = 0                              // goes up when a school is opened from the list: start on its first day
    var opening = false                              // a school was picked, and its logo is still on its way to its tile

    init() {
        let d = UserDefaults.standard
        #if DEBUG
        // For the simulator checks only (never in the released app): "-HLFresh YES" forgets everything first.
        if d.bool(forKey: "HLFresh") {
            if let id = Bundle.main.bundleIdentifier { d.removePersistentDomain(forName: id) }
            for dir in [FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first, Saved.folder].compactMap({ $0 }) {
                for f in (try? FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil)) ?? [] { try? FileManager.default.removeItem(at: f) }
            }
        }
        #endif
        let list = SchoolList.cached(), all = list ?? [.hellgate]
        var picked = Family.schools(in: all)
        // Never opened before: wait for the list to pick from.
        if list == nil, d.object(forKey: Keys.schools) == nil, MenuLoader.cached(.hellgate) == nil { picked = [] }
        let last = d.string(forKey: Keys.school), now = picked.first { $0.id == last } ?? picked.first ?? .hellgate
        schools = all
        mine = picked
        ready = !picked.isEmpty
        school = now
        Theme.school = now
        likes = []; plan = [:]; show = [:]
        hintDone = d.bool(forKey: Keys.hint)
        reminderOn = d.bool(forKey: Keys.reminder)
        menu = MenuLoader.cached(now)
        load()
    }

    /// What this family saved for the school on screen.
    private func load() {
        likes = Set(defaults.stringArray(forKey: own(Keys.likes)) ?? [])
        plan = (defaults.dictionary(forKey: own(Keys.plan)) as? [String: String]) ?? [:]
        let saved = (defaults.dictionary(forKey: own(Keys.meals)) as? [String: Bool]) ?? [:]
        show = Dictionary(uniqueKeysWithValues: MealID.allCases.map { ($0, saved[$0.rawValue] ?? true) })
        if !school.meals.contains(where: { show[$0] == true }) { for m in school.meals { show[m] = true } }
        prunePlan()
    }
    private func own(_ key: String) -> String { Keys.own(key, school) }

    // MARK: Schools

    /// A new list: names and colors may have changed, and schools may have come or gone.
    private func take(_ list: [SchoolInfo]) {
        schools = list
        let now = Family.schools(in: list)
        ready = true
        let note = Family.goneNote(list, always: now.isEmpty)
        guard let first = now.first else { mine = []; gone = note; picking = true; return }
        if defaults.object(forKey: Keys.schools) == nil { Family.save(now) } else { Family.keepNames(now) }
        defer { if let note { gone = note; picking = true } }
        if mine.isEmpty { picking = false }      // the school that was gone is back
        if mine != now { mine = now }
        if let same = now.first(where: { $0.id == school.id }) { if same != school { school = same } } else { use(first, startOver: true) }
    }

    /// The family picked these (in this order).
    func keep(_ ids: [String]) {
        mine = ids.compactMap { id in schools.first { $0.id == id } }
        Family.save(mine)
        Task { await fetchOthers(); await remind() }
    }

    /// Puts a school on screen. startOver: from its first day, as if the app was just opened.
    func use(_ s: SchoolInfo, startOver: Bool = false) {
        school = s
        defaults.set(s.id, forKey: Keys.school)
        load()
        loadFailed = false
        if startOver { round += 1 }
        menu = menus[s.id] ?? MenuLoader.cached(s)
        if stale(s) { Task { await fetchMenu(s) } }
    }

    // MARK: Menu

    var pick: LunchMenu.Pick? { menu?.pick(now) }

    private func stale(_ s: SchoolInfo) -> Bool { fetched[s.id].map { Date().timeIntervalSince($0) > 30 * 60 } ?? true }

    /// Asks for the school list and the menus of all of this family's schools. false: the server couldn't be reached.
    @discardableResult func refresh() async -> Bool {
        asked = Date()
        let started = asked
        now = School.now()
        let listing = Task { try? await SchoolList.fetch() }
        // The first time, or nothing left of what they picked: which schools are there? (Without an answer, the last list.)
        if mine.isEmpty, let list = await listing.value ?? SchoolList.cached() { take(list) }
        ready = true
        if mine.isEmpty && picking {
            WidgetCenter.shared.reloadAllTimelines()
            await remind()
            return true
        }
        await fetchMenu(school)
        if let list = await listing.value, list != schools { await landed(); take(list) }
        await fetchOthers(all: true)
        WidgetCenter.shared.reloadAllTimelines()
        await remind()
        return (fetched[school.id] ?? .distantPast) >= started
    }

    /// Pulled down: the same, and it says so for a moment if there was no answer.
    func pull() async {
        // On its own: the phone drops what a pull started when the screen is drawn again in the meantime.
        let ok = await Task { await refresh() }.value
        offline = !ok
        guard !ok else { return }
        var stay = 4.0
        #if DEBUG
        stay = max(stay, defaults.double(forKey: "HLStay"))     // the simulator checks need longer to find it
        #endif
        Task { try? await Task.sleep(nanoseconds: UInt64(stay * 1_000_000_000)); offline = false }
    }

    private func fetchMenu(_ s: SchoolInfo) async {
        loading = true
        do {
            let fresh = try await MenuLoader.fetch(s)
            menus[s.id] = fresh
            fetched[s.id] = Date()
            if s.id == school.id {
                if menu != nil { await landed() }
                if s.id == school.id { menu = fresh; loadFailed = false }
            }
        } catch {
            if s.id == school.id && menu == nil { loadFailed = true }
        }
        loading = false
    }
    /// Every tile is drawn again for a new menu, so that waits until the logo has landed.
    private func landed() async {
        for _ in 0..<80 where opening { try? await Task.sleep(nanoseconds: 50_000_000) }
    }

    /// The family's other schools, so a tap shows them at once and they're there without a connection.
    private func fetchOthers(all: Bool = false) async {
        for s in mine where s.id != school.id && (all || stale(s)) {
            if let m = try? await MenuLoader.fetch(s) { menus[s.id] = m; fetched[s.id] = Date() }
        }
    }
    private func remind() async {
        var all: [Reminders.Source] = []
        for s in mine.isEmpty ? schools.filter({ $0 == school }) : mine { if let menu = menus[s.id] ?? MenuLoader.cached(s) { all.append((s, menu)) } }
        await Reminders.update(all, on: reminderOn)
    }

    /// Back in the app: recompute the day, and look for new menus. (Not right after it was opened: that already looked.)
    func comeBack() async {
        let n = School.now()
        if School.key(n.day) != School.key(now.day) || n.hour != now.hour { now = n }
        if !loading && Date().timeIntervalSince(asked) > 5 { await refresh() }
    }

    // MARK: Favorites and School/Home

    private func foodKey(_ meal: MealID, _ s: String) -> String {
        meal.rawValue + "|" + s.lowercased().split(whereSeparator: \.isWhitespace).joined(separator: " ")
    }
    func isFav(_ meal: MealID, _ s: String) -> Bool { likes.contains(foodKey(meal, s)) }
    func toggleFav(_ meal: MealID, _ s: String) {
        let k = foodKey(meal, s)
        if likes.contains(k) { likes.remove(k) } else { likes.insert(k) }
        defaults.set(Array(likes).sorted(), forKey: own(Keys.likes))
        dismissHint()
    }

    func planFor(_ d: Date) -> String? { plan[School.key(d)] }
    func setPlan(_ d: Date, _ v: String) {
        let k = School.key(d)
        if plan[k] == v { plan[k] = nil } else { plan[k] = v }   // tapping the chosen one again clears it
        defaults.set(plan, forKey: own(Keys.plan))
        dismissHint()
    }
    /// Forget choices older than about three months.
    private func prunePlan() {
        let cut = School.key(School.add(now.day, -90))
        let kept = plan.filter { $0.key >= cut && ($0.value == "school" || $0.value == "home") }
        if kept.count != plan.count { plan = kept; defaults.set(plan, forKey: own(Keys.plan)) }
    }

    func dismissHint() {
        guard !hintDone else { return }
        hintDone = true
        defaults.set(true, forKey: Keys.hint)
    }

    // MARK: Which meals to show

    func toggleMeal(_ id: MealID) {
        show[id] = !(show[id] ?? true)
        if !school.meals.contains(where: { show[$0] == true }) { show[id] = true }   // keep at least one
        defaults.set(Dictionary(uniqueKeysWithValues: show.map { ($0.key.rawValue, $0.value) }), forKey: own(Keys.meals))
    }

    // MARK: Reminder

    func turnReminderOn() async {
        let granted = await Reminders.requestPermission()
        if !granted {
            reminderNote = await Reminders.isDenied()
                ? "Notifications are off for \(Brand.name). Turn them on in Settings › \(Brand.name) › Notifications."
                : "No problem. Turn it on any time."
            return
        }
        reminderOn = true
        defaults.set(true, forKey: Keys.reminder)
        await remind()
        reminderNote = "Done. " + Reminders.words(reminderAt, " on ") + "."
    }

    /// The family picked a time. The wheel says every minute it passes, so the phone is told once it has stopped.
    func setReminder(at minutes: Int) {
        guard minutes != reminderAt, (0..<24 * 60).contains(minutes) else { return }
        reminderAt = minutes
        defaults.set(minutes, forKey: Keys.reminderAt)
        reminderNote = "Done. " + Reminders.words(minutes, " on ") + "."
        settling?.cancel()
        settling = Task { try? await Task.sleep(nanoseconds: 700_000_000); if !Task.isCancelled { await remind() } }
    }

    func turnReminderOff() async {
        reminderOn = false
        defaults.set(false, forKey: Keys.reminder)
        await remind()
        reminderNote = "Reminder off."
    }
}

/// The lunch reminder, scheduled on the phone from the menus: one notification per school for each school day ahead that
/// its menu covers. Rescheduled whenever the menus are fetched. At the time the family picked (7:30 PM until they do): from
/// 2 PM on it's about tomorrow's lunch, earlier in the day about today's. The app itself changes days at 2 PM too.
enum Reminders {
    typealias Source = (school: SchoolInfo, menu: LunchMenu)
    static let taskID = "com.l33dot.hawkslunch.refresh"
    private static let prefix = "hl-evening-"

    /// Minutes after midnight, in Montana.
    static var at: Int {
        let d = UserDefaults.standard
        guard d.object(forKey: Keys.reminderAt) != nil else { return 19 * 60 + 30 }
        return min(max(d.integer(forKey: Keys.reminderAt), 0), 24 * 60 - 1)
    }
    static func sameDay(_ at: Int) -> Bool { at < School.switchHour * 60 }
    /// "7:30 PM, school nights"
    static func words(_ at: Int, _ between: String = ", ") -> String {
        let h = at / 60, m = at % 60
        return "\(h % 12 == 0 ? 12 : h % 12):\(m < 10 ? "0" : "")\(m) \(h < 12 ? "AM" : "PM")" + between + (sameDay(at) ? "school days" : "school nights")
    }

    static func requestPermission() async -> Bool {
        (try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound])) ?? false
    }

    static func isDenied() async -> Bool {
        await UNUserNotificationCenter.current().notificationSettings().authorizationStatus == .denied
    }

    static func update(_ all: [Source], on: Bool) async {
        let center = UNUserNotificationCenter.current()
        let old = await center.pendingNotificationRequests().map(\.identifier).filter { $0.hasPrefix(prefix) }
        center.removePendingNotificationRequests(withIdentifiers: old)
        guard on, !all.isEmpty else { return }
        let status = await center.notificationSettings().authorizationStatus
        guard status == .authorized || status == .provisional else { return }
        let today = School.now().day, time = at, same = sameDay(time)
        // The phone keeps at most 64 of these. Night by night, so every school gets the nights that come first.
        var count = 0
        for i in 0..<45 { for s in all where count < (all.count == 1 ? 40 : 60) {
            let evening = School.add(today, i)
            guard let msg = s.menu.reminder(for: same ? evening : School.add(evening, 1), today: same, name: all.count > 1 ? s.school.name : "") else { continue }
            let fire = School.at(evening, hour: time / 60, minute: time % 60)
            let wait = fire.timeIntervalSinceNow
            guard wait > 60 else { continue }
            let content = UNMutableNotificationContent()
            content.title = msg.title
            content.body = msg.body
            content.sound = .default
            let req = UNNotificationRequest(identifier: prefix + School.key(evening) + "-" + s.school.id, content: content,
                                            trigger: UNTimeIntervalNotificationTrigger(timeInterval: wait, repeats: false))
            try? await center.add(req)
            count += 1
            #if DEBUG
            if count <= 3 { NSLog("HLRemind %@ | %@ | %@", fire.description, msg.title, msg.body) }
            #endif
        } }
    }

    static func scheduleBackgroundRefresh() {
        let req = BGAppRefreshTaskRequest(identifier: taskID)
        req.earliestBeginDate = Date(timeIntervalSinceNow: 6 * 3600)
        try? BGTaskScheduler.shared.submit(req)
    }
}
