import AVFoundation
import CoreImage
import UIKit

// Разбор кадров видоискателя: гистограмма, зебра (пересветы), подсветка резкости.
// Работает на уменьшенной копии кадра ~10 раз в секунду.
final class FrameAnalyzer: NSObject, AVCaptureVideoDataOutputSampleBufferDelegate {
    struct Result {
        let overlay: CGImage?
        let histogram: Histogram
    }

    var onResult: ((Result) -> Void)?
    var zebra = true
    var peaking = false

    private let ctx = CIContext(options: [.cacheIntermediates: false])
    private let space = CGColorSpaceCreateDeviceRGB()
    private var frame = 0
    private let lock = NSLock()
    private var last: CGImage?

    func latestImage() -> CGImage? {
        lock.lock(); defer { lock.unlock() }
        return last
    }

    func captureOutput(_ output: AVCaptureOutput, didOutput sampleBuffer: CMSampleBuffer, from connection: AVCaptureConnection) {
        frame += 1
        guard frame % 3 == 0, let pb = CMSampleBufferGetImageBuffer(sampleBuffer) else { return }
        let ci = CIImage(cvPixelBuffer: pb)
        let e = ci.extent
        guard e.width > 0, e.height > 0 else { return }
        let w = 360
        let h = max(1, Int((Double(w) * Double(e.height) / Double(e.width)).rounded()))
        let scaled = ci.transformed(by: CGAffineTransform(translationX: -e.minX, y: -e.minY))
            .transformed(by: CGAffineTransform(scaleX: CGFloat(w) / e.width, y: CGFloat(h) / e.height))
        guard let cg = ctx.createCGImage(scaled, from: CGRect(x: 0, y: 0, width: w, height: h)) else { return }
        lock.lock(); last = cg; lock.unlock()
        onResult?(analyze(cg))
    }

    func analyze(_ cg: CGImage) -> Result {
        let w = cg.width, h = cg.height, n = w * h
        var px = [UInt8](repeating: 0, count: n * 4)
        let info = CGImageAlphaInfo.premultipliedLast.rawValue
        px.withUnsafeMutableBytes { buf in
            if let c = CGContext(data: buf.baseAddress, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4,
                                 space: space, bitmapInfo: info) {
                c.draw(cg, in: CGRect(x: 0, y: 0, width: w, height: h))
            }
        }
        var lum = [Float](repeating: 0, count: 64), hr = lum, hg = lum, hb = lum
        var y = [Int32](repeating: 0, count: n)
        var over = [UInt8](repeating: 0, count: n * 4)
        var hi = 0, lo = 0
        let doZebra = zebra, doPeak = peaking
        px.withUnsafeBufferPointer { p in
            over.withUnsafeMutableBufferPointer { o in
                for i in 0..<n {
                    let r = Int32(p[i * 4]), g = Int32(p[i * 4 + 1]), b = Int32(p[i * 4 + 2])
                    let l = (r * 54 + g * 183 + b * 19) >> 8
                    y[i] = l
                    lum[Int(l) >> 2] += 1; hr[Int(r) >> 2] += 1; hg[Int(g) >> 2] += 1; hb[Int(b) >> 2] += 1
                    let m = max(r, max(g, b))
                    if m >= 250 {
                        hi += 1
                        if doZebra {
                            let x = i % w, yy = i / w
                            if ((x + yy) / 5) % 2 == 0 { o[i * 4 + 3] = 170 }
                        }
                    } else if m <= 4 { lo += 1 }
                }
                if doPeak && w > 2 && h > 2 {
                    for yy in 1..<(h - 1) {
                        let row = yy * w
                        for x in 1..<(w - 1) {
                            let i = row + x
                            let gx = (y[i - w + 1] + 2 * y[i + 1] + y[i + w + 1]) - (y[i - w - 1] + 2 * y[i - 1] + y[i + w - 1])
                            let gy = (y[i + w - 1] + 2 * y[i + w] + y[i + w + 1]) - (y[i - w - 1] + 2 * y[i - w] + y[i - w + 1])
                            if abs(gx) + abs(gy) > 230 {
                                o[i * 4] = 40; o[i * 4 + 1] = 255; o[i * 4 + 2] = 90; o[i * 4 + 3] = 255
                            }
                        }
                    }
                }
            }
        }
        func norm(_ a: [Float]) -> [Float] {
            // пики по краям не должны сплющивать середину
            let mid = a[1..<63].max() ?? 1
            let m = max(mid, 1)
            return a.map { min(1, $0 / m) }
        }
        let hist = Histogram(luma: norm(lum), r: norm(hr), g: norm(hg), b: norm(hb),
                             clipHigh: Double(hi) / Double(n) > 0.002, clipLow: Double(lo) / Double(n) > 0.02)
        var overlay: CGImage?
        if doZebra || doPeak, let prov = CGDataProvider(data: Data(over) as CFData) {
            overlay = CGImage(width: w, height: h, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: w * 4, space: space,
                              bitmapInfo: CGBitmapInfo(rawValue: info), provider: prov, decode: nil,
                              shouldInterpolate: false, intent: .defaultIntent)
        }
        return Result(overlay: overlay, histogram: hist)
    }
}
