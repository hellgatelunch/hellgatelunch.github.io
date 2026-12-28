// A school's menu, read from https://bigskylunch.com/data/menu.json (the same file the web app reads; other
// schools have their own),
// and the rules for which day to show. A straight port of web/app.js, so the iPhone app, its widgets
// and the website always agree. Used by both the app and the widget extension.
import Foundation

// MARK: - School calendar (Montana time, wherever the phone is)

enum School {
    static let tz = TimeZone(identifier: "America/Denver")!
    static let cal: Calendar = {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = tz
        c.locale = Locale(identifier: "en_US_POSIX")
        return c
    }()
    /// After 2 PM, the app shows the next school day.
    static let switchHour = 14
    static let site: URL = {
        #if DEBUG
        // For the simulator checks only (never in the released app): "-HLSite http://localhost:8791/".
        if let s = UserDefaults.standard.string(forKey: "HLSite"), let u = URL(string: s) { return u }
        #endif
        return URL(string: "https://bigskylunch.com/")!
    }()

    static let dow = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
    static let mon = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
    static let monLong = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]

    /// Noon on a calendar day, in Montana.
    static func day(_ y: Int, _ m: Int, _ d: Int) -> Date {
        cal.date(from: DateComponents(timeZone: tz, year: y, month: m, day: d, hour: 12))!
    }
    /// Today (as noon) and the hour, in Montana.
    static func now(_ at: Date = Date()) -> (day: Date, hour: Int) {
        #if DEBUG
        // For the store screenshots only (never in the released app): "-HLNow 2026-12-09-09" pretends it's 9 AM that day.
        if let t = UserDefaults.standard.string(forKey: "HLNow")?.split(separator: "-").compactMap({ Int($0) }), t.count == 4 {
            return (day(t[0], t[1], t[2]), t[3])
        }
        #endif
        let c = cal.dateComponents([.year, .month, .day, .hour], from: at)
        return (day(c.year!, c.month!, c.day!), c.hour!)
    }
    static func add(_ d: Date, _ n: Int) -> Date { cal.date(byAdding: .day, value: n, to: d)! }
    static func key(_ d: Date) -> String {
        let c = cal.dateComponents([.year, .month, .day], from: d)
        return String(format: "%04d-%02d-%02d", c.year!, c.month!, c.day!)
    }
    /// 0 = Sunday ... 6 = Saturday (like JavaScript's getDay).
    static func weekday(_ d: Date) -> Int { cal.component(.weekday, from: d) - 1 }
    static func month(_ d: Date) -> Int { cal.component(.month, from: d) }   // 1...12
    static func dayOfMonth(_ d: Date) -> Int { cal.component(.day, from: d) }
    static func isWeekend(_ d: Date) -> Bool { let w = weekday(d); return w == 0 || w == 6 }
    static func monday(_ d: Date) -> Date { add(d, -((weekday(d) + 6) % 7)) }
    /// The first of the month, n months from d's. And a month as "2026-12", for comparing.
    static func monthStart(_ d: Date, _ n: Int = 0) -> Date { cal.date(byAdding: .month, value: n, to: day(cal.component(.year, from: d), month(d), 1))! }
    static func monthKey(_ d: Date) -> String { String(key(d).prefix(7)) }
    static func date(_ key: String) -> Date? {
        let a = key.split(separator: "-").compactMap { Int($0) }
        return a.count == 3 ? day(a[0], a[1], a[2]) : nil
    }
    static func days(from a: Date, to b: Date) -> Int { Int(((b.timeIntervalSince(a)) / 86400).rounded()) }

    /// "Tuesday, Dec 8"
    static func longLabel(_ d: Date) -> String { "\(dow[weekday(d)]), \(mon[month(d) - 1]) \(dayOfMonth(d))" }
    /// "Tue, Dec 8"
    static func shortLabel(_ d: Date) -> String { "\(dow[weekday(d)].prefix(3)), \(mon[month(d) - 1]) \(dayOfMonth(d))" }
    /// A moment in Montana time: that day at hour:minute.
    static func at(_ d: Date, hour: Int, minute: Int = 0) -> Date {
        let c = cal.dateComponents([.year, .month, .day], from: d)
        return cal.date(from: DateComponents(timeZone: tz, year: c.year, month: c.month, day: c.day, hour: hour, minute: minute))!
    }
}

// MARK: - The data

enum MealID: String, CaseIterable, Identifiable {
    case breakfast, brk = "break", lunch
    var id: String { rawValue }
    var short: String { self == .breakfast ? "Breakfast" : self == .brk ? "Break" : "Lunch" }
    var long: String { self == .breakfast ? "Breakfast" : self == .brk ? "Breakfast @ Break" : "Lunch" }
}

/// A picture of the school's box, for days whose words couldn't be read.
struct Picture: Equatable {
    let img: String
    let w: Double
    let h: Double
    let note: Bool
    var url: URL? {
        guard img.range(of: #"^cells(-breakfast)?/\d{4}-\d\d-\d\d\.png$"#, options: .regularExpression) != nil,
              w > 0, w < 5000, h > 0, h < 5000 else { return nil }
        return URL(string: "data/" + img, relativeTo: School.site)?.absoluteURL
    }
}

/// What's served for one meal on one day. nil (elsewhere) means that month's menu isn't posted yet.
enum Serving: Equatable {
    case items([String])
    case off(String)
    case picture(Picture)
    case unreadable(source: URL?)

    var items: [String]? { if case .items(let i) = self { return i }; return nil }
    var main: String? { items?.first }
    var sides: [String] { Array((items ?? []).dropFirst()) }
    var offText: String? { if case .off(let t) = self { return t }; return nil }
    var picture: Picture? { if case .picture(let p) = self { return p }; return nil }
    /// Real food (words, or a picture that isn't just a note).
    var isReal: Bool {
        switch self {
        case .items: return true
        case .picture(let p): return !p.note
        default: return false
        }
    }
}

struct MonthlyMenu {
    var monthsOK: [String: Bool] = [:]
    var monthSource: [String: URL] = [:]
    var days: [String: Serving] = [:]
    var noLunch: Set<String> = []
}

struct BreakMenu {
    struct Rotation { let months: [Int]; let days: [[String]] }
    let rotations: [Rotation]
    let always: [String]
    let note: String?
    /// Break menus that go day by day (from the menu planner) instead of the same every week.
    var days: [String: [String]] = [:]
}

struct LunchMenu {
    /// Lunch days typed into the site's code: a list, or nil for "No school".
    var typed: [String: [String]?] = [:]
    var lunch = MonthlyMenu()
    var breakfast = MonthlyMenu()
    var brk: BreakMenu?
    var page: URL?

    // MARK: Parsing (strict: anything odd is dropped, never shown)

    enum ParseError: Error { case notAMenu }

    static func parse(_ data: Data) throws -> LunchMenu {
        guard let root = try JSONSerialization.jsonObject(with: data) as? [String: Any] else { throw ParseError.notAMenu }
        var m = LunchMenu()
        m.lunch = monthly(root)
        if let b = root["breakfast"] as? [String: Any] { m.breakfast = monthly(b) }
        if let t = root["typed"] as? [String: Any] {
            for (k, v) in t where isDateKey(k) {
                if v is NSNull { m.typed[k] = .some(nil) } else if let list = strings(v) { m.typed[k] = .some(list) }
            }
        }
        if let b = root["break"] as? [String: Any] {
            let rots = (b["menus"] as? [[String: Any]] ?? []).compactMap { r -> BreakMenu.Rotation? in
                guard let months = r["months"] as? [Int], let days = r["days"] as? [Any] else { return nil }
                let d = days.compactMap { strings($0) }
                return d.count == 5 ? BreakMenu.Rotation(months: months, days: d) : nil
            }
            var days: [String: [String]] = [:]
            for (k, v) in b["days"] as? [String: Any] ?? [:] where isDateKey(k) {
                if let d = v as? [String: Any], let list = strings(d["items"]), !list.isEmpty { days[k] = list }
            }
            if !rots.isEmpty || !days.isEmpty { m.brk = BreakMenu(rotations: rots, always: strings(b["always"]) ?? [], note: text(b["note"], max: 300), days: days) }
        }
        if let p = root["page"] as? String { m.page = schoolURL(p) }
        return m
    }

    private static func monthly(_ o: [String: Any]) -> MonthlyMenu {
        var mm = MonthlyMenu()
        if let months = o["months"] as? [String: Any] {
            for (k, v) in months {
                guard let mo = v as? [String: Any] else { continue }
                mm.monthsOK[k] = (mo["ok"] as? Bool) ?? true
                if let s = mo["source"] as? String, let u = schoolURL(s) { mm.monthSource[k] = u }
            }
        }
        if let days = o["days"] as? [String: Any] {
            for (k, v) in days where isDateKey(k) {
                guard let d = v as? [String: Any] else { continue }
                if let list = strings(d["items"]), !list.isEmpty { mm.days[k] = .items(list) }
                else if let off = text(d["off"]) { mm.days[k] = .off(off) }
                else if let img = d["img"] as? String, let w = (d["w"] as? NSNumber)?.doubleValue, let h = (d["h"] as? NSNumber)?.doubleValue {
                    mm.days[k] = .picture(Picture(img: img, w: w, h: h, note: (d["note"] as? Bool) ?? false))
                }
            }
        }
        if let nl = o["noLunch"] as? [String] { mm.noLunch = Set(nl.filter(isDateKey)) }
        return mm
    }

    private static func isDateKey(_ k: String) -> Bool { k.range(of: #"^\d{4}-\d\d-\d\d$"#, options: .regularExpression) != nil }
    /// Plain text only: short, no control or markup characters.
    private static func text(_ v: Any?, max: Int = 160) -> String? {
        guard let s = v as? String else { return nil }
        let t = s.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !t.isEmpty, t.count <= max, t.rangeOfCharacter(from: CharacterSet.controlCharacters.union(CharacterSet(charactersIn: "<>"))) == nil else { return nil }
        return t
    }
    private static func strings(_ v: Any?) -> [String]? {
        guard let a = v as? [Any] else { return nil }
        let out = a.compactMap { text($0) }
        return out.count == a.count ? out : nil
    }
    /// The school's own pages and files only, over https.
    static func schoolURL(_ s: String) -> URL? {
        guard let u = URL(string: s), u.scheme == "https", let h = u.host?.lowercased(),
              h == "resources.finalsite.net" || h.hasSuffix(".finalsite.net") || h == "hellgate.k12.mt.us" || h.hasSuffix(".hellgate.k12.mt.us") else { return nil }
        return u
    }

    // MARK: What's served

    private func fromMonthly(_ meal: MonthlyMenu, _ k: String) -> Serving? {
        if let d = meal.days[k] { return d }
        if meal.noLunch.contains(k) { return .off("Nothing listed") }
        let mk = String(k.prefix(7))
        if let ok = meal.monthsOK[mk], !ok { return .unreadable(source: meal.monthSource[mk]) }
        return nil
    }

    /// One meal on a day; nil if that month's menu isn't posted yet (or no break menu that day).
    func serving(_ id: MealID, _ d: Date) -> Serving? {
        let k = School.key(d)
        switch id {
        case .lunch:
            if let t = typed[k] { return t.map { .items($0) } ?? .off("No school") }
            return fromMonthly(lunch, k)
        case .breakfast:
            return fromMonthly(breakfast, k)
        case .brk:
            // Day by day, or (Breakfast @ Break) the same menu every week of a month. On school days only.
            guard let b = brk, !School.isWeekend(d), isSchoolDay(d) else { return nil }
            if let own = b.days[k] { return .items(own) }
            let month = School.month(d), wd = School.weekday(d)
            for r in b.rotations where r.months.contains(month) { return .items(r.days[wd - 1] + b.always) }
            return nil
        }
    }

    func isSchoolDay(_ d: Date) -> Bool {
        !School.isWeekend(d) && ((serving(.lunch, d)?.isReal ?? false) || (serving(.breakfast, d)?.isReal ?? false))
    }

    /// Every day the menus say something about (so swiping knows where to stop).
    var dates: [Date] {
        Set(Array(typed.keys) + Array((brk?.days ?? [:]).keys) + [lunch, breakfast].flatMap { Array($0.days.keys) + Array($0.noLunch) }).compactMap(School.date)
    }

    struct Pick { let day: Date; let ok: Bool; let label: String? }

    /// Today until 2 PM, then the next school day. Skips days off; stops where the menus run out.
    func pick(_ now: (day: Date, hour: Int)) -> Pick {
        var day = now.hour >= School.switchHour ? School.add(now.day, 1) : now.day
        for _ in 0..<21 {
            if !School.isWeekend(day) {
                if serving(.lunch, day) == nil && serving(.breakfast, day) == nil { break }
                if isSchoolDay(day) { return Pick(day: day, ok: true, label: LunchMenu.label(day, today: now.day)) }
            }
            day = School.add(day, 1)
        }
        return Pick(day: day, ok: false, label: nil)
    }

    static func label(_ day: Date, today: Date) -> String {
        switch School.days(from: today, to: day) {
        case 0: return "Today"
        case 1: return "Tomorrow"
        default: return School.longLabel(day)
        }
    }

    /// A day off: one line instead of three empty meals (or the school's note picture).
    func offDay(_ d: Date) -> (text: String?, note: Picture?) {
        let L = serving(.lunch, d), B = serving(.breakfast, d)
        if let off = L?.offText ?? B?.offText, off != "Nothing listed" { return (off, nil) }
        if let n = L?.picture ?? B?.picture, n.note { return (nil, n) }
        if L == nil && B == nil { return (Self.notPosted, nil) }
        return ("No meals listed", nil)
    }

    /// The reminder about a day's lunch: the evening before, or (today) that same day. The same words as the website's and Android's.
    /// name: the school's, for a family with kids at more than one.
    func reminder(for day: Date, today: Bool = false, name: String = "") -> (title: String, body: String)? {
        if School.isWeekend(day) { return nil }
        let L = serving(.lunch, day), B = serving(.breakfast, day)
        let lReal = L?.isReal ?? false, bReal = B?.isReal ?? false
        if !lReal && !bReal { return nil }
        let when = name.isEmpty ? (today ? "Today" : "Tomorrow") : "\(name), \(today ? "today" : "tomorrow")"
        let title = lReal ? (L?.main.map { "\(when): \($0)" } ?? "\(when): see the lunch menu") : "\(when) (\(School.dow[School.weekday(day)]))"
        var parts: [String] = []
        if bReal { parts.append(B?.main.map { "Breakfast: \($0)" } ?? "Breakfast: see the menu") }
        if lReal { parts.append("Tap to pick School or Home") }
        return (String(title.prefix(80)), String(parts.joined(separator: " · ").prefix(120)))
    }

    /// A day off in one line (the same words as the website).
    func offText(_ d: Date) -> String { offDay(d).text ?? "See the school's note" }

    /// Why a meal has no food to name.
    static func whyNot(_ s: Serving?) -> String {
        switch s {
        case .off(let t)?: return t
        case .unreadable?: return "Couldn't read this menu"
        case .picture?: return "See the school's menu"
        default: return notPosted
        }
    }

    static let notPosted = "Menu not posted yet"
}

// MARK: - Loading and caching (each of the app and the widget keeps its own copy)

/// The last school list and menus, kept on the phone so they still show without a connection. Not in the Caches folder,
/// which the phone empties when it runs low on space; and not in backups, as they can always be downloaded again.
enum Saved {
    private static let old = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first   // where they were before
    static let folder: URL? = {
        guard var dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first?.appendingPathComponent("menus") else { return nil }
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        var keep = URLResourceValues()
        keep.isExcludedFromBackup = true
        try? dir.setResourceValues(keep)
        return dir
    }()
    static func read(_ name: String) -> Data? {
        for dir in [folder, old] { if let f = dir?.appendingPathComponent(name), let data = try? Data(contentsOf: f) { return data } }
        return nil
    }
    static func write(_ data: Data, _ name: String) {
        guard let f = folder?.appendingPathComponent(name) else { return }
        try? data.write(to: f, options: .atomic)
    }
}

enum MenuLoader {
    private static func file(_ s: SchoolInfo) -> String { s.isFirst ? "menu.json" : "menu-\(s.id).json" }

    /// A school's last menu downloaded, if any.
    static func cached(_ s: SchoolInfo) -> LunchMenu? { Saved.read(file(s)).flatMap { try? LunchMenu.parse($0) } }

    /// Downloads a school's menu (and keeps a copy for offline use).
    static func fetch(_ s: SchoolInfo) async throws -> LunchMenu {
        guard let url = URL(string: s.menu, relativeTo: School.site)?.absoluteURL else { throw URLError(.badURL) }
        var req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 20)
        req.setValue("application/json", forHTTPHeaderField: "Accept")
        let (data, resp) = try await URLSession.shared.data(for: req)
        guard (resp as? HTTPURLResponse)?.statusCode == 200, data.count < 5_000_000 else { throw URLError(.badServerResponse) }
        let menu = try LunchMenu.parse(data)
        Saved.write(data, file(s))
        return menu
    }
}
