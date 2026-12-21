// Regenerate Resources/AppIcon.icns on macOS with swift Tools/MakeIcon.swift.
import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

let space = CGColorSpace(name: CGColorSpace.sRGB)!

func color(_ rgb: Int, _ alpha: CGFloat = 1) -> CGColor {
    let components = [16, 8, 0].map { CGFloat((rgb >> $0) & 255) / 255 }
    return CGColor(colorSpace: space, components: components + [alpha])!
}

func gradient(_ colors: CGColor...) -> CGGradient {
    CGGradient(colorsSpace: space, colors: colors as CFArray, locations: nil)!
}

// Keep the rounded tile inside the macOS icon grid. Coordinates start at top left.
func tilePath() -> CGPath {
    let p = CGMutablePath()
    p.move(to: CGPoint(x: 380, y: 100))
    var transform = CGAffineTransform.identity
    for _ in 0..<4 {
        p.addLine(to: CGPoint(x: 644, y: 100), transform: transform)
        p.addCurve(to: CGPoint(x: 867, y: 157), control1: CGPoint(x: 765, y: 100),
                   control2: CGPoint(x: 818, y: 108), transform: transform)
        p.addCurve(to: CGPoint(x: 924, y: 380), control1: CGPoint(x: 916, y: 206),
                   control2: CGPoint(x: 924, y: 259), transform: transform)
        transform = transform.concatenating(CGAffineTransform(a: 0, b: 1, c: -1, d: 0, tx: 1024, ty: 0))
    }
    p.closeSubpath()
    return p
}

func draw(size: Int) -> CGImage {
    let scale = CGFloat(size) / 1024
    let c = CGContext(data: nil, width: size, height: size, bitsPerComponent: 8,
                      bytesPerRow: size * 4, space: space,
                      bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    c.scaleBy(x: scale, y: scale)
    c.translateBy(x: 0, y: 1024)
    c.scaleBy(x: 1, y: -1)
    let tile = tilePath()
    c.saveGState()
    c.setShadow(offset: CGSize(width: 0, height: -13 * scale), blur: 22 * scale,
                color: color(0x081123, 0.34))
    c.addPath(tile)
    c.setFillColor(color(0x132431))
    c.fillPath()
    c.restoreGState()

    c.addPath(tile)
    c.clip()
    c.drawLinearGradient(gradient(color(0x294457), color(0x122734), color(0x091D24)),
                         start: CGPoint(x: 285, y: 100), end: CGPoint(x: 650, y: 924),
                         options: [.drawsBeforeStartLocation, .drawsAfterEndLocation])
    let glow = CGPoint(x: 885, y: 290)
    c.drawRadialGradient(gradient(color(0x0CC599, 0.23), color(0x0CC599, 0)),
                         startCenter: glow, startRadius: 0, endCenter: glow,
                         endRadius: 655, options: [])
    c.saveGState()
    c.addPath(tile)
    c.setLineWidth(9)
    c.replacePathWithStrokedPath()
    c.clip()
    c.drawLinearGradient(gradient(color(0xEAFEFF, 0.26), color(0xA6D2EC, 0.05), color(0x04090E, 0.35)),
                         start: CGPoint(x: 512, y: 100), end: CGPoint(x: 512, y: 924), options: [])
    c.restoreGState()

    let small = size <= 32
    let outer: CGFloat = small ? 105 : 96
    let inner: CGFloat = small ? 42 : 40
    let width: CGFloat = small ? 76 : 66
    func circle(_ x: CGFloat, _ y: CGFloat, _ radius: CGFloat) -> CGPath {
        CGPath(ellipseIn: CGRect(x: x - radius, y: y - radius,
                                 width: 2 * radius, height: 2 * radius), transform: nil)
    }
    func paint(_ path: CGPath, _ fill: CGGradient) {
        c.saveGState()
        c.addPath(path)
        c.clip()
        c.drawLinearGradient(fill, start: CGPoint(x: 480, y: 220),
                             end: CGPoint(x: 540, y: 800),
                             options: [.drawsBeforeStartLocation, .drawsAfterEndLocation])
        c.restoreGState()
    }
    let mint = gradient(color(0x7BFFCE), color(0x10D6A6))
    let white = gradient(color(0xFFFFFF), color(0xE0F7FF))
    c.setShadow(offset: CGSize(width: 0, height: -9 * scale), blur: 15 * scale,
                color: color(0x02111B, 0.32))
    c.beginTransparencyLayer(auxiliaryInfo: nil)
    let fork = CGMutablePath()
    fork.move(to: CGPoint(x: 365, y: 705))
    fork.addCurve(to: CGPoint(x: 666, y: 347), control1: CGPoint(x: 365, y: 488),
                  control2: CGPoint(x: 666, y: 617))
    paint(fork.copy(strokingWithWidth: width, lineCap: .round, lineJoin: .round, miterLimit: 1), mint)
    paint(circle(666, 347, outer), mint)
    paint(CGPath(rect: CGRect(x: 365 - width / 2, y: 315, width: width, height: 390),
                 transform: nil), white)
    for y: CGFloat in [315, 705] {
        paint(circle(365, y, outer), white)
        c.addPath(circle(365, y, inner))
        c.setBlendMode(.clear)
        c.fillPath()
        c.setBlendMode(.normal)
    }
    c.endTransparencyLayer()
    return c.makeImage()!
}

func buildIcon() throws {
    let files = FileManager.default
    let project = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
    let output = project.appendingPathComponent("Resources/AppIcon.icns")
    let directory = files.temporaryDirectory.appendingPathComponent(UUID().uuidString + ".iconset")
    try files.createDirectory(at: directory, withIntermediateDirectories: true)
    defer { try? files.removeItem(at: directory) }
    for size in [16, 32, 128, 256, 512] {
        for scale in [1, 2] {
            let name = "icon_\(size)x\(size)" + (scale == 1 ? ".png" : "@2x.png")
            let url = directory.appendingPathComponent(name)
            let png = CGImageDestinationCreateWithURL(url as CFURL, UTType.png.identifier as CFString, 1, nil)!
            CGImageDestinationAddImage(png, draw(size: size * scale), nil)
            guard CGImageDestinationFinalize(png) else { throw CocoaError(.fileWriteUnknown) }
        }
    }
    let iconutil = Process()
    iconutil.executableURL = URL(fileURLWithPath: "/usr/bin/iconutil")
    iconutil.arguments = ["-c", "icns", "-o", output.path, directory.path]
    try iconutil.run()
    iconutil.waitUntilExit()
    guard iconutil.terminationStatus == 0 else { throw CocoaError(.fileWriteUnknown) }
}
do {
    try buildIcon()
} catch {
    FileHandle.standardError.write(Data("Icon creation failed: \(error.localizedDescription)\n".utf8))
    exit(1)
}
