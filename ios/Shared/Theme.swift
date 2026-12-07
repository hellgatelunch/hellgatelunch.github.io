// Hawks colors, matching the web app (web/style.css). Light and dark versions where they differ.
import SwiftUI
import UIKit

extension Color {
    init(hex: UInt32) {
        self.init(red: Double((hex >> 16) & 0xFF) / 255, green: Double((hex >> 8) & 0xFF) / 255, blue: Double(hex & 0xFF) / 255)
    }
    /// One color in light mode, another in dark mode.
    static func adaptive(_ light: UInt32, _ dark: UInt32) -> Color {
        Color(UIColor { $0.userInterfaceStyle == .dark ? UIColor(rgb: dark) : UIColor(rgb: light) })
    }
}

extension UIColor {
    convenience init(rgb: UInt32) {
        self.init(red: CGFloat((rgb >> 16) & 0xFF) / 255, green: CGFloat((rgb >> 8) & 0xFF) / 255, blue: CGFloat(rgb & 0xFF) / 255, alpha: 1)
    }
}

enum Theme {
    static let green = Color(hex: 0x29610B)            // header band, lunch
    static let gold = Color(hex: 0xF2C200)             // breakfast, highlights, chosen buttons
    static let goldDark = Color(hex: 0xF2CC3D)
    static let bg = Color.adaptive(0xF1F1EF, 0x121411)
    static let card = Color.adaptive(0xFFFFFF, 0x1D201C)
    static let ink = Color.adaptive(0x161A15, 0xEEF0EC)
    static let muted = Color.adaptive(0x6A7066, 0x9DA399)
    static let soft = Color.adaptive(0xEDEEEA, 0x2A2E28)
    /// Meal label colors (text on cards).
    static let lunchText = Color.adaptive(0x29610B, 0x43961A)
    static let breakfastText = Color.adaptive(0x7A5C00, 0xF2CC3D)
    static let breakText = Color.adaptive(0x5E645B, 0xB3B9AF)

    static func mealColor(_ id: MealID) -> Color {
        switch id {
        case .lunch: return lunchText
        case .breakfast: return breakfastText
        case .brk: return breakText
        }
    }
    static func mealBar(_ id: MealID) -> Color {
        switch id {
        case .lunch: return green
        case .breakfast: return gold
        case .brk: return Color.adaptive(0x6A7066, 0x9DA399)
        }
    }
}
