import AppKit

let width = 660, height = 410
let image = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: width * 2, pixelsHigh: height * 2, bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
image.size = NSSize(width: width, height: height)
let graphics = NSGraphicsContext(bitmapImageRep: image)!
NSGraphicsContext.current = graphics
let ink = NSColor(srgbRed: 0.056, green: 0.059, blue: 0.069, alpha: 1)
let ember = NSColor(srgbRed: 1, green: 0.365, blue: 0.156, alpha: 1)
let cream = NSColor(srgbRed: 1, green: 0.96, blue: 0.91, alpha: 1)
ink.setFill()
NSRect(x: 0, y: 0, width: width, height: height).fill()

func dot(_ x: Double, _ y: Double, _ radius: Double, _ color: NSColor) {
    color.setFill()
    NSBezierPath(ovalIn: NSRect(x: x - radius, y: 410 - y - radius, width: radius * 2, height: radius * 2)).fill()
}

func halo(_ x: Double, _ y: Double, _ radius: Double, _ color: NSColor) {
    let gradient = NSGradient(starting: color, ending: color.withAlphaComponent(0))!
    gradient.draw(fromCenter: NSPoint(x: x, y: 410 - y), radius: 0, toCenter: NSPoint(x: x, y: 410 - y), radius: radius, options: [])
}

func label(_ text: String, _ y: Double, _ size: Double, _ weight: NSFont.Weight, _ color: NSColor) {
    let value = NSAttributedString(string: text, attributes: [.font: NSFont.systemFont(ofSize: size, weight: weight), .foregroundColor: color, .kern: -size * 0.026])
    value.draw(at: NSPoint(x: (660 - value.size().width) / 2, y: 410 - y - value.size().height / 2))
}

halo(80, 206, 230, ember.withAlphaComponent(0.115))
halo(578, 182, 248, NSColor.systemIndigo.withAlphaComponent(0.14))
for row in 0..<39 {
    let t = Double(row) / 38
    for col in 0...136 {
        let x = Double(col) * 5 - 10
        let side = pow(abs(x - 330) / 330, 2.6)
        let arc = sin(t * .pi + x / 115) * side
        let y = 189 + (t - 0.5) * (36 + side * 344) + arc * 64
        let fade = 0.22 + side * 0.46
        dot(x, y, 0.65 + side * 0.46, (x < 330 ? ember : cream).withAlphaComponent(fade))
    }
}
for x in [158.0, 502.0] {
    halo(x, 190, 146, ink)
    for i in 0..<108 {
        let angle = Double(i) * .pi / 54
        if sin(angle) < 0.78 {
            dot(x + cos(angle) * 83, 190 + sin(angle) * 83, 0.94, cream.withAlphaComponent(0.32))
        }
    }
}
halo(330, 190, 75, ink)
for x in -5...5 {
    dot(330 + Double(x) * 6, 190, 2.05, ember.withAlphaComponent(0.4 + Double(x + 5) * 0.06))
}
for sign in [-1.0, 1.0] {
    for n in 1...4 { dot(360 - Double(n) * 6, 190 + sign * Double(n) * 6, 2.05, ember) }
}
label("Install Kage", 60, 28, .semibold, cream)
label("Drag Kage to Applications", 338, 17, .medium, cream)
label("Then open Kage from Applications to finish setup.", 364, 13, .regular, cream.withAlphaComponent(0.68))
try image.representation(using: .tiff, properties: [.compressionMethod: NSBitmapImageRep.TIFFCompression.lzw.rawValue])!.write(to: URL(fileURLWithPath: CommandLine.arguments[1]))
