import SwiftUI
import WebKit

// Command Line Tools ship the State property wrapper without the SwiftUI macro plugin.
private typealias ViewState<Value> = State<Value>

private enum Server: String, CaseIterable {
    case local = "http://127.0.0.1:4317"
    case hosted = "https://backlog.imprfct.dev"

    var url: URL { URL(string: rawValue)! }
    var label: String { self == .local ? "Local (127.0.0.1:4317)" : "backlog.imprfct.dev" }

    func contains(_ target: URL) -> Bool {
        target.scheme == url.scheme && target.host == url.host && target.port == url.port
            && target.user == nil && target.password == nil
    }
}

@MainActor
private final class LocalService: NSObject, NSApplicationDelegate {
    private var child: Process?

    private func responds() async -> Bool {
        var request = URLRequest(url: Server.local.url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 1)
        request.httpMethod = "HEAD"
        return (try? await URLSession.shared.data(for: request)) != nil
    }

    func startIfNeeded() async {
        if await responds() || Task.isCancelled { return }
        if child?.isRunning != true {
            let build = Bundle.main.bundleURL.deletingLastPathComponent()
            let desktop = build.deletingLastPathComponent()
            let project = desktop.deletingLastPathComponent()
            let node = build.appending(path: "node")
            let files = FileManager.default
            guard build.lastPathComponent == "build", desktop.lastPathComponent == "desktop",
                  files.isExecutableFile(atPath: node.path),
                  files.isReadableFile(atPath: project.appending(path: "server/index.ts").path),
                  files.isReadableFile(atPath: project.appending(path: "dist/index.html").path) else { return }

            let process = Process()
            process.currentDirectoryURL = project
            process.executableURL = node
            process.arguments = ["server/index.ts"]
            var environment = ProcessInfo.processInfo.environment
            environment["HOST"] = Server.local.url.host
            environment["PORT"] = Server.local.url.port.map(String.init)
            process.environment = environment
            do {
                try process.run()
                child = process
            } catch {
                return
            }
        }
        for _ in 0..<40 {
            guard child?.isRunning == true, !Task.isCancelled else { return }
            try? await Task.sleep(for: .milliseconds(100))
            if await responds() { return }
        }
    }

    func applicationWillTerminate(_ notification: Notification) {
        if let child, child.isRunning { child.terminate() }
    }
}

@main
struct BacklogApp: App {
    @NSApplicationDelegateAdaptor(LocalService.self) private var service
    @AppStorage("server") private var server = Server.local
    @ViewState private var attempt = 0

    var body: some Scene {
        Window("Backlog", id: "library") {
            Library(server: server, service: service, retry: reload)
                .id(server)
                .id(attempt)
                .frame(minWidth: 640, minHeight: 480)
                .preferredColorScheme(.dark)
        }
        .defaultSize(width: 1280, height: 840)
        .commands {
            CommandMenu("Server") {
                Picker("Server", selection: $server) {
                    ForEach(Server.allCases, id: \.self) { server in
                        Text(server.label).tag(server)
                    }
                }
                .pickerStyle(.inline)
                Divider()
                Button("Reload", action: reload).keyboardShortcut("r")
            }
        }
    }

    private func reload() {
        attempt += 1
    }
}

private enum LoadState {
    case starting, loading, loaded, failed
}

private struct Library: View {
    let server: Server
    let service: LocalService
    let retry: () -> Void
    @ViewState private var state = LoadState.starting

    var body: some View {
        ZStack {
            Color(white: 10 / 255)
            if state == .failed {
                VStack(spacing: 14) {
                    Image(systemName: "network.slash")
                        .font(.system(size: 36))
                        .foregroundStyle(Color(red: 216 / 255, green: 137 / 255, blue: 139 / 255))
                    Text("Can’t reach \(server.label)").font(.title2.bold())
                    Text(server == .local
                        ? "Start the local server or choose another server from the Server menu."
                        : "Check your connection or choose Local from the Server menu.")
                        .foregroundStyle(.secondary)
                    Button("Try again", action: retry).keyboardShortcut(.defaultAction)
                }
            } else {
                if state != .starting {
                    LibraryPage(server: server, state: $state)
                        .opacity(state == .loaded ? 1 : 0)
                }
                if state != .loaded {
                    ProgressView("Opening Backlog…")
                }
            }
        }
        .task {
            if server == .local { await service.startIfNeeded() }
            state = .loading
        }
    }
}

private struct LibraryPage: NSViewRepresentable {
    let server: Server
    @Binding var state: LoadState

    func makeCoordinator() -> Coordinator {
        Coordinator(server: server, state: $state)
    }

    func makeNSView(context: Context) -> WKWebView {
        let view = WKWebView()
        view.navigationDelegate = context.coordinator
        view.uiDelegate = context.coordinator
        view.load(URLRequest(url: server.url, timeoutInterval: 20))
        return view
    }

    func updateNSView(_ view: WKWebView, context: Context) {}

    @MainActor
    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate {
        let server: Server
        @Binding var state: LoadState

        init(server: Server, state: Binding<LoadState>) {
            self.server = server
            self._state = state
        }

        func webView(_ view: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
            guard let url = action.request.url else { return .cancel }
            if server.contains(url) {
                return .allow
            }
            if action.navigationType == .linkActivated && url.scheme == "https" && url.user == nil {
                NSWorkspace.shared.open(url)
            }
            return .cancel
        }

        func webView(_ view: WKWebView, decidePolicyFor response: WKNavigationResponse) async -> WKNavigationResponsePolicy {
            guard response.isForMainFrame else { return .cancel }
            guard let http = response.response as? HTTPURLResponse,
                  let url = http.url, server.contains(url), http.statusCode < 400 else {
                state = .failed
                return .cancel
            }
            return .allow
        }

        func webView(_ view: WKWebView, didFinish navigation: WKNavigation!) {
            state = .loaded
        }

        func webView(_ view: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
            state = .failed
        }

        func webView(_ view: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
            state = .failed
        }

        func webViewWebContentProcessDidTerminate(_ view: WKWebView) {
            state = .failed
        }

        func webView(_ view: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
                     initiatedByFrame frame: WKFrameInfo) async -> [URL]? {
            guard frame.isMainFrame, let window = view.window else { return nil }
            let panel = NSOpenPanel()
            panel.allowedContentTypes = [.json]
            return await panel.beginSheetModal(for: window) == .OK ? panel.urls : nil
        }
    }
}
