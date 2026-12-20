import AVFoundation
import AVKit
import SwiftUI
import UIKit

// Живая картинка с камеры + касания: тап — фокус и экспозиция, долгое нажатие — блокировка AE/AF,
// щипок — зум. Кнопки громкости и щелчок AirPods — спуск (iOS 17.2+).
struct CameraPreview: UIViewRepresentable {
    @ObservedObject var cam: CameraModel

    func makeUIView(context: Context) -> PreviewUIView {
        let v = PreviewUIView()
        v.backgroundColor = .black
        v.previewLayer.session = cam.isDemo ? nil : cam.session
        v.previewLayer.videoGravity = .resizeAspectFill
        if let c = v.previewLayer.connection, c.isVideoRotationAngleSupported(90) { c.videoRotationAngle = 90 }
        return v
    }

    func updateUIView(_ v: PreviewUIView, context: Context) {
        if !cam.isDemo, v.previewLayer.session == nil { v.previewLayer.session = cam.session }
        if let c = v.previewLayer.connection, c.isVideoRotationAngleSupported(90), c.videoRotationAngle != 90 {
            c.videoRotationAngle = 90
        }
    }
}

final class PreviewUIView: UIView {
    override class var layerClass: AnyClass { AVCaptureVideoPreviewLayer.self }
    var previewLayer: AVCaptureVideoPreviewLayer { layer as! AVCaptureVideoPreviewLayer }
}

// Прозрачный слой касаний поверх видоискателя (работает и в демо-режиме).
struct TouchLayer: UIViewRepresentable {
    @ObservedObject var cam: CameraModel

    func makeUIView(context: Context) -> TouchUIView {
        let v = TouchUIView()
        v.cam = cam
        v.setup()
        return v
    }

    func updateUIView(_ uiView: TouchUIView, context: Context) {}
}

final class TouchUIView: UIView {
    weak var cam: CameraModel?
    private var pinchBase: CGFloat = 1

    func setup() {
        backgroundColor = .clear
        let tap = UITapGestureRecognizer(target: self, action: #selector(onTap(_:)))
        let long = UILongPressGestureRecognizer(target: self, action: #selector(onLong(_:)))
        long.minimumPressDuration = 0.5
        let pinch = UIPinchGestureRecognizer(target: self, action: #selector(onPinch(_:)))
        addGestureRecognizer(tap); addGestureRecognizer(long); addGestureRecognizer(pinch)
        if #available(iOS 17.2, *) {
            let shutter = AVCaptureEventInteraction { [weak self] event in
                if event.phase == .ended { self?.cam?.shutterTap() }
            }
            addInteraction(shutter)
        }
    }

    private func unit(_ g: UIGestureRecognizer) -> CGPoint {
        let p = g.location(in: self)
        return CGPoint(x: clamp(p.x / max(bounds.width, 1), 0, 1), y: clamp(p.y / max(bounds.height, 1), 0, 1))
    }

    @objc private func onTap(_ g: UITapGestureRecognizer) {
        guard let cam = cam else { return }
        if cam.selected != nil { cam.selected = nil; return }
        cam.tap(at: unit(g))
    }

    @objc private func onLong(_ g: UILongPressGestureRecognizer) {
        if g.state == .began { cam?.lockAt(unit(g)) }
    }

    @objc private func onPinch(_ g: UIPinchGestureRecognizer) {
        guard let cam = cam else { return }
        if g.state == .began { pinchBase = cam.zoom }
        cam.setZoom(pinchBase * g.scale)
    }
}
