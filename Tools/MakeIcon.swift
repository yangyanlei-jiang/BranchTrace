// Generate the macOS, Windows and web icons with swift Tools/MakeIcon.swift.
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


// A six-lobed glass lens with gently alternating curves.
func lensPath() -> CGPath {
    let p = CGMutablePath()
    for i in 0..<360 {
        let a = CGFloat(i) * .pi / 180
        let t = a + .pi / 2 - 0.215
        let radius = 278 + 52 * sqrt(0.015 + pow(sin(3 * t), 2)) - 4 * cos(3 * t)
        let point = CGPoint(x: 512 + radius * cos(a), y: 512 + radius * sin(a))
        if i == 0 { p.move(to: point) } else { p.addLine(to: point) }
    }
    p.closeSubpath()
    return p
}

// Rounded junctions keep the silhouette continuous, even at menu-bar sizes.
func forkPath(compact: Bool) -> CGPath {
    let p = CGMutablePath()
    func curve(_ a: CGFloat, _ b: CGFloat, _ c: CGFloat, _ d: CGFloat, _ x: CGFloat, _ y: CGFloat) {
        p.addCurve(to: CGPoint(x: x, y: y), control1: CGPoint(x: a, y: b), control2: CGPoint(x: c, y: d))
    }
    p.move(to: CGPoint(x: 431, y: 323))
    curve(392, 323, 364, 353, 364, 390)
    curve(364, 435, 400, 439, 400, 473)
    p.addLine(to: CGPoint(x: 400, y: 565))
    curve(400, 598, 364, 603, 364, 648)
    curve(364, 686, 394, 715, 431, 715)
    curve(469, 715, 498, 685, 498, 648)
    curve(498, 621, 483, 611, 483, 596)
    curve(483, 562, 613, 564, 658, 484)
    curve(672, 459, 706, 455, 706, 409)
    curve(706, 370, 676, 341, 638, 341)
    curve(601, 341, 571, 370, 571, 409)
    curve(571, 433, 583, 444, 583, 454)
    curve(583, 476, 533, 487, 478, 511)
    curve(466, 516, 462, 513, 462, 502)
    p.addLine(to: CGPoint(x: 462, y: 473))
    curve(462, 440, 498, 435, 498, 390)
    curve(498, 353, 468, 323, 431, 323)
    p.closeSubpath()
    if compact {
        return p.union(p.copy(strokingWithWidth: 18, lineCap: .round, lineJoin: .round, miterLimit: 1))
    }
    var result: CGPath = p
    for y: CGFloat in [390, 648] {
        result = result.subtracting(CGPath(ellipseIn: CGRect(x: 403, y: y-28, width: 56, height: 56), transform: nil))
    }
    return result
}

func draw(size: Int, inset: CGFloat = 100, compact: Bool = false) -> CGImage {
    let scale = CGFloat(size) / (1024 - 2 * (100 - inset))
    let c = CGContext(data: nil, width: size, height: size, bitsPerComponent: 8,
                      bytesPerRow: size * 4, space: space,
                      bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    c.translateBy(x: CGFloat(size) / 2, y: CGFloat(size) / 2)
    c.scaleBy(x: scale, y: -scale)
    c.translateBy(x: -512, y: -512)
    func clipped(_ shape: CGPath, _ draw: () -> Void) {
        c.saveGState()
        c.addPath(shape)
        c.clip()
        draw()
        c.restoreGState()
    }
    func wash(_ shade: CGGradient, from: CGPoint, to: CGPoint) {
        c.drawLinearGradient(shade, start: from, end: to,
                             options: [.drawsBeforeStartLocation, .drawsAfterEndLocation])
    }
    func light(_ x: CGFloat, _ y: CGFloat, _ radius: CGFloat, _ rgb: Int, _ opacity: CGFloat) {
        let center = CGPoint(x: x, y: y)
        let glow = gradient(color(rgb, opacity), color(rgb, opacity * 0.48), color(rgb, 0))
        c.drawRadialGradient(glow, startCenter: center, startRadius: 0, endCenter: center,
                             endRadius: radius, options: [])
    }
    func edge(_ path: CGPath, _ width: CGFloat, _ paint: CGColor,
              blur: CGFloat = 0, offset: CGFloat = 0) {
        c.saveGState()
        if blur > 0 {
            // Offset the stroke beyond the canvas so only its blurred light falls on the glass.
            c.setShadow(offset: CGSize(width: -1400 * scale, height: -offset * scale), blur: blur * scale, color: paint)
            c.translateBy(x: 1400, y: 0)
        }
        c.addPath(path)
        c.setLineWidth(width)
        c.setLineJoin(.round)
        c.setStrokeColor(blur > 0 ? color(0xFFFFFF) : paint)
        c.strokePath()
        c.restoreGState()
    }
    func cast(_ path: CGPath, _ paint: CGColor, blur: CGFloat, offset: CGFloat) {
        c.saveGState()
        c.setShadow(offset: CGSize(width: 0, height: -offset * scale), blur: blur * scale, color: paint)
        c.setFillColor(paint)
        c.addPath(path)
        c.fillPath()
        c.restoreGState()
    }

    let tile = tilePath(), lens = lensPath(), fork = forkPath(compact: compact)
    cast(tile, color(0x394F77, 0.39), blur: 18, offset: 11)
    clipped(tile) {
        wash(gradient(color(0xF0F7FF), color(0xF5FAFF), color(0xD6E1F1)),
             from: CGPoint(x: 526, y: 100), to: CGPoint(x: 440, y: 919))
        light(733, 287, 524, 0xC2F8FF, 0.64)
        light(390, 245, 333, 0xCCDFFF, 0.47)
        light(524, 678, 383, 0x639DF1, 0.18)
        edge(tile, 26, color(0xFFFFFF, 0.88), blur: 16, offset: 6)
        edge(tile, 6, color(0xFFFFFF))
        cast(lens, color(0x5276C9, 0.57), blur: 23, offset: 15)
    }
    clipped(lens) {
        wash(gradient(color(0x7FE1FD), color(0x56D7FF), color(0x53A2FF)),
             from: CGPoint(x: 530, y: 196), to: CGPoint(x: 477, y: 801))
        light(568, 638, 286, 0x2640D9, 0.84)
        light(663, 443, 222, 0x26EEF9, 0.75)
        light(380, 384, 198, 0x82EDFF, 0.64)
        light(360, 612, 240, 0x33CEFE, 0.76)
        // Diffuse light deep in the glass, a white lip and a narrow blue outline.
        edge(lens, 152, color(0xC4FFFF, 0.66), blur: 94, offset: 20)
        edge(lens, 103, color(0xF2FFFF, 0.96), blur: 29, offset: 1)
        edge(lens, 52, color(0xC5EFFF, 0.75), blur: 12, offset: -4)
        edge(lens, 36, color(0x6CA4FF, 0.54), blur: 12, offset: 1)
        edge(lens, 18, color(0xFFFFFF, 0.91), blur: 7, offset: 1)
        edge(lens, 9, color(0x5396FF, 0.55))
        edge(lens, 4, color(0x557CB9, 0.79))
        light(451, 236, 145, 0xF5FFFF, 0.42)
        light(682, 696, 172, 0xD8FCFF, 0.20)
        cast(fork, color(0x023BB7, 0.43), blur: 48, offset: 20)
    }
    clipped(fork) {
        wash(gradient(color(0x004767), color(0x002979), color(0x030262)),
             from: CGPoint(x: 608, y: 330), to: CGPoint(x: 447, y: 706))
        light(624, 351, 176, 0x007690, 0.35)
    }
    return c.makeImage()!
}

func png(_ image: CGImage) throws -> Data {
    let data = NSMutableData()
    guard let destination = CGImageDestinationCreateWithData(data, UTType.png.identifier as CFString, 1, nil)
    else { throw CocoaError(.fileWriteUnknown) }
    CGImageDestinationAddImage(destination, image, nil)
    guard CGImageDestinationFinalize(destination) else { throw CocoaError(.fileWriteUnknown) }
    return data as Data
}


// ICO directory entries refer to PNG payloads. Windows encodes 256 as 0.
func windowsIcon() throws -> Data {
    let sizes = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256]
    var directory = Data(), bitmaps = Data()
    func write<T: FixedWidthInteger>(_ value: T) {
        withUnsafeBytes(of: value.littleEndian) { directory.append(contentsOf: $0) }
    }
    write(UInt16(0))
    write(UInt16(1))
    write(UInt16(sizes.count))
    for size in sizes {
        let bitmap = try png(draw(size: size, inset: 50, compact: size <= 32))
        let dimension = UInt8(size == 256 ? 0 : size)
        directory.append(contentsOf: [dimension, dimension, 0, 0])
        write(UInt16(1))
        write(UInt16(32))
        write(UInt32(bitmap.count))
        write(UInt32(6 + 16 * sizes.count + bitmaps.count))
        bitmaps.append(bitmap)
    }
    return directory + bitmaps
}

func buildIcon() throws {
    let files = FileManager.default
    let project = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
    let directory = files.temporaryDirectory.appendingPathComponent(UUID().uuidString + ".iconset")
    try files.createDirectory(at: directory, withIntermediateDirectories: true)
    defer { try? files.removeItem(at: directory) }
    for size in [16, 32, 128, 256, 512] {
        for scale in [1, 2] {
            let name = "icon_\(size)x\(size)" + (scale == 1 ? ".png" : "@2x.png")
            let pixels = size * scale
            let image = draw(size: pixels, compact: pixels <= 32)
            try png(image).write(to: directory.appendingPathComponent(name))
        }
    }
    let output = project.appendingPathComponent("Resources/AppIcon.icns")
    let iconutil = Process()
    iconutil.executableURL = URL(fileURLWithPath: "/usr/bin/iconutil")
    iconutil.arguments = ["-c", "icns", "-o", output.path, directory.path]
    try iconutil.run()
    iconutil.waitUntilExit()
    guard iconutil.terminationStatus == 0 else { throw CocoaError(.fileWriteUnknown) }
    try windowsIcon().write(to: project.appendingPathComponent("Windows/BranchTrace.ico"), options: .atomic)
    // The browser favicon needs less padding than a macOS Dock tile.
    try png(draw(size: 96, inset: 32)).write(to: project.appendingPathComponent("Demo/favicon.png"), options: .atomic)
}

do {
    try buildIcon()
} catch {
    FileHandle.standardError.write(Data("Icon creation failed: \(error.localizedDescription)\n".utf8))
    exit(1)
}
