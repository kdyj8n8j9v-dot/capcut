import SwiftUI
import UIKit

// Колесо-линейка под большим пальцем: тянешь вбок — значение щёлкает по делениям, с отдачей.
struct WheelView: View {
    let count: Int
    let index: Int
    let majorEvery: Int
    var labelEvery: Int = 0
    let label: (Int) -> String
    let onChange: (Int) -> Void
    var onDrag: (Bool) -> Void = { _ in }

    @State private var start: Int?
    @State private var residual: CGFloat = 0
    private let spacing: CGFloat = 13
    private let haptic = UISelectionFeedbackGenerator()

    var body: some View {
        GeometryReader { geo in
            let mid = geo.size.width / 2
            ZStack(alignment: .top) {
                Canvas { ctx, size in
                    let visible = Int(size.width / spacing / 2) + 2
                    let lo = max(0, index - visible), hi = min(count - 1, index + visible)
                    if lo <= hi {
                        for k in lo...hi {
                            let x = mid + CGFloat(k - index) * spacing + residual
                            let major = k % majorEvery == 0
                            let fade = 1 - min(1, abs(x - mid) / mid) * 0.85
                            var p = Path()
                            p.move(to: CGPoint(x: x, y: 4))
                            p.addLine(to: CGPoint(x: x, y: major ? 22 : 14))
                            ctx.stroke(p, with: .color(.white.opacity(Double(fade) * (major ? 0.95 : 0.55))), lineWidth: major ? 1.6 : 1)
                            let le = labelEvery > 0 ? labelEvery : majorEvery
                            if k % le == 0 && abs(k - index) >= max(2, le / 2 + 1) {
                                ctx.draw(Text(label(k)).font(.system(size: 11, weight: .semibold)).foregroundColor(.white.opacity(Double(fade) * 0.75)),
                                         at: CGPoint(x: x, y: 34))
                            }
                        }
                    }
                }
                Capsule().fill(Color.accent).frame(width: 3, height: 28).offset(y: 1)
                Text(label(index))
                    .font(.system(size: 16, weight: .heavy).monospacedDigit())
                    .foregroundColor(.accent)
                    .offset(y: 26)
            }
            .frame(width: geo.size.width, height: geo.size.height, alignment: .top)
            .contentShape(Rectangle())
            .gesture(
                DragGesture(minimumDistance: 0)
                    .onChanged { v in
                        if start == nil { start = index; haptic.prepare(); onDrag(true) }
                        let steps = Int((-v.translation.width / spacing).rounded())
                        let ni = clamp((start ?? index) + steps, 0, count - 1)
                        residual = v.translation.width + CGFloat(steps) * spacing
                        if ni == 0 || ni == count - 1 { residual = 0 }
                        if ni != index { onChange(ni); haptic.selectionChanged() }
                    }
                    .onEnded { _ in
                        start = nil
                        withAnimation(.easeOut(duration: 0.12)) { residual = 0 }
                        onDrag(false)
                    }
            )
        }
    }
}

extension Color {
    static let accent = Color(red: 1, green: 0.8, blue: 0)
    static let panel = Color(red: 0.11, green: 0.11, blue: 0.12)
}
