import Cocoa
import WebKit

// Multi-device browser driver for the end-to-end sync test (macOS only). Reads JSON commands, one per line, on stdin
// and answers one JSON line per command on stdout. Every "device" is a WKWebView with its own non-persistent data
// store, i.e. its own cookies and localStorage, like separate browsers.
//   {"id":1,"op":"new","dev":"A"}
//   {"id":2,"op":"load","dev":"A","url":"http://..."}        waits for the (redirected) page to finish loading
//   {"id":3,"op":"eval","dev":"A","js":"return 1 + 1"}       function body; may use await; its return value is the result
//   {"id":4,"op":"shot","dev":"A","path":"/tmp/x.png"}   saves a PNG of the page
//   {"op":"quit"}

final class Device: NSObject, WKNavigationDelegate, WKUIDelegate {
    let web: WKWebView
    let window: NSWindow
    var onLoad: (() -> Void)?
    override init() {
        let cfg = WKWebViewConfiguration()
        cfg.websiteDataStore = .nonPersistent()
        web = WKWebView(frame: NSRect(x: 0, y: 0, width: 1300, height: 900), configuration: cfg)
        window = NSWindow(contentRect: NSRect(x: -20000, y: -20000, width: 1300, height: 900), styleMask: [.borderless], backing: .buffered, defer: false)
        super.init()
        window.contentView = web
        window.orderBack(nil)
        web.navigationDelegate = self
        web.uiDelegate = self
    }
    func webView(_ w: WKWebView, didFinish n: WKNavigation!) { let f = onLoad; onLoad = nil; f?() }
    func webView(_ w: WKWebView, didFail n: WKNavigation!, withError e: Error) { let f = onLoad; onLoad = nil; f?() }
    func webView(_ w: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError e: Error) { let f = onLoad; onLoad = nil; f?() }
    func webView(_ w: WKWebView, runJavaScriptConfirmPanelWithMessage m: String, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) { completionHandler(true) }
}

var devices: [String: Device] = [:]
func reply(_ id: Int, _ ok: Bool, _ result: Any?) {
    var o: [String: Any] = ["id": id, "ok": ok]
    if let r = result { o["result"] = r }
    if let d = try? JSONSerialization.data(withJSONObject: o, options: [.fragmentsAllowed]), let s = String(data: d, encoding: .utf8) { print(s); fflush(stdout) }
}

func handle(_ cmd: [String: Any]) {
    let id = cmd["id"] as? Int ?? 0
    switch cmd["op"] as? String ?? "" {
    case "new":
        devices[cmd["dev"] as? String ?? ""] = Device(); reply(id, true, nil)
    case "load":
        guard let d = devices[cmd["dev"] as? String ?? ""], let u = URL(string: cmd["url"] as? String ?? "") else { return reply(id, false, "bad load") }
        d.onLoad = { DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { reply(id, true, d.web.url?.absoluteString) } }
        d.web.load(URLRequest(url: u))
    case "eval":
        guard let d = devices[cmd["dev"] as? String ?? ""] else { return reply(id, false, "no such device") }
        d.web.callAsyncJavaScript(cmd["js"] as? String ?? "", arguments: [:], in: nil, in: .page) { r in
            switch r {
            case .success(let v): reply(id, true, v is NSNull ? nil : v)
            case .failure(let e): reply(id, false, "\(e)")
            }
        }
    case "shot":
        guard let d = devices[cmd["dev"] as? String ?? ""], let path = cmd["path"] as? String else { return reply(id, false, "bad shot") }
        d.web.takeSnapshot(with: nil) { img, _ in
            if let t = img?.tiffRepresentation, let r = NSBitmapImageRep(data: t), let p = r.representation(using: .png, properties: [:]) { try? p.write(to: URL(fileURLWithPath: path)) }
            reply(id, true, path)
        }
    case "quit": exit(0)
    default: reply(id, false, "unknown op")
    }
}

let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
DispatchQueue.global().async {
    while let line = readLine() {
        guard let data = line.data(using: .utf8), let cmd = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { continue }
        DispatchQueue.main.async { handle(cmd) }
    }
    exit(0)
}
app.run()
