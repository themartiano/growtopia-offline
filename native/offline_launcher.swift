import Cocoa
import ImageIO
import UniformTypeIdentifiers

// Growtopia Offline launcher. Opening the app starts everything: it downloads
// the item database on first launch, starts the local server and opens the
// installed Growtopia client against it. Players log in with a GrowID inside
// the game. Closing the game stops the server and quits the launcher.

struct LauncherConfiguration {
    let root: URL       // project files: src/, tools/, node_modules/
    let node: URL
    let home: URL       // saves and runtime files (GROWTOPIA_OFFLINE_HOME)
    let logs: URL
    let packaged: Bool

    var runner: URL { root.appendingPathComponent("tools/run-offline-lab.sh") }
    var lanJoiner: URL { root.appendingPathComponent("tools/join-lan.sh") }
    var setup: URL { root.appendingPathComponent("tools/setup.mjs") }
    var finder: URL { root.appendingPathComponent("tools/find-growtopia-client.sh") }
    var sessionLog: URL { logs.appendingPathComponent("game.log") }
    var serverLog: URL { logs.appendingPathComponent("server.log") }

    var environment: [String: String] {
        var env = ProcessInfo.processInfo.environment
        env["PATH"] = node.deletingLastPathComponent().path + ":/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin:/usr/local/bin"
        env["GROWTOPIA_OFFLINE_HOME"] = home.path
        env["GROWTOPIA_OFFLINE_LOG_DIR"] = logs.path
        env["DEVELOPER_DIR"] = env["DEVELOPER_DIR"] ?? "/Library/Developer/CommandLineTools"
        return env
    }

    static func load(bundle: Bundle = .main) throws -> LauncherConfiguration {
        let files = FileManager.default
        let library = files.urls(for: .libraryDirectory, in: .userDomainMask)[0]
        var config: LauncherConfiguration
        if let resources = bundle.resourceURL, files.fileExists(atPath: resources.appendingPathComponent("app/src/server.mjs").path) {
            config = LauncherConfiguration(
                root: resources.appendingPathComponent("app"),
                node: resources.appendingPathComponent("node/bin/node"),
                home: library.appendingPathComponent("Application Support/Growtopia Offline"),
                logs: library.appendingPathComponent("Logs/Growtopia Offline"),
                packaged: true)
        } else if let root = bundle.object(forInfoDictionaryKey: "OfflineProjectRoot") as? String,
                  let node = bundle.object(forInfoDictionaryKey: "OfflineNodePath") as? String {
            // A development build runs straight from the repository and keeps
            // its saves there.
            let rootURL = URL(fileURLWithPath: root)
            config = LauncherConfiguration(root: rootURL, node: URL(fileURLWithPath: node),
                                           home: rootURL, logs: rootURL.appendingPathComponent("runtime/logs"), packaged: false)
        } else {
            throw failure("This copy of Growtopia Offline is incomplete. Download it again.")
        }
        for path in [config.runner.path, config.lanJoiner.path, config.finder.path, config.node.path] {
            guard files.isExecutableFile(atPath: path) else {
                throw failure("A required file is missing (\(URL(fileURLWithPath: path).lastPathComponent)). Download Growtopia Offline again.")
            }
        }
        if let override = ProcessInfo.processInfo.environment["GROWTOPIA_OFFLINE_HOME"], !override.isEmpty {
            config = LauncherConfiguration(root: config.root, node: config.node, home: URL(fileURLWithPath: override),
                                           logs: URL(fileURLWithPath: override).appendingPathComponent("logs"), packaged: config.packaged)
        }
        try files.createDirectory(at: config.home, withIntermediateDirectories: true)
        try files.createDirectory(at: config.logs, withIntermediateDirectories: true)
        return config
    }

    // Runs a helper to completion, returning its exit status and output.
    func run(_ executable: URL, _ arguments: [String], output: ((String) -> Void)? = nil) -> (Int32, String) {
        let process = Process(), pipe = Pipe()
        process.executableURL = executable
        process.arguments = arguments
        process.currentDirectoryURL = root
        process.environment = environment
        process.standardInput = FileHandle.nullDevice
        process.standardOutput = pipe
        process.standardError = pipe
        var collected = ""
        let lock = NSLock()
        pipe.fileHandleForReading.readabilityHandler = { handle in
            let data = handle.availableData
            guard !data.isEmpty, let text = String(data: data, encoding: .utf8) else { return }
            lock.lock(); collected += text; lock.unlock()
            for line in text.split(separator: "\n") { output?(String(line)) }
        }
        do { try process.run() } catch { return (127, error.localizedDescription) }
        process.waitUntilExit()
        pipe.fileHandleForReading.readabilityHandler = nil
        let rest = pipe.fileHandleForReading.readDataToEndOfFile()
        lock.lock(); collected += String(data: rest, encoding: .utf8) ?? ""; lock.unlock()
        return (process.terminationStatus, collected)
    }
}

func failure(_ message: String) -> NSError {
    NSError(domain: "GrowtopiaOffline", code: 1, userInfo: [NSLocalizedDescriptionKey: message])
}

func validIPv4(_ value: String) -> Bool {
    let parts = value.split(separator: ".", omittingEmptySubsequences: false)
    guard parts.count == 4 else { return false }
    let octets = parts.compactMap { part -> Int? in
        guard !part.isEmpty, part.allSatisfy({ $0.isNumber }), let number = Int(part), number <= 255 else { return nil }
        return number
    }
    return octets.count == 4 && octets != [0, 0, 0, 0] && !(224...239).contains(octets[0])
}

func validLANInvite(_ value: String) -> Bool {
    value.range(of: "^[0-9a-f]{64}$", options: .regularExpression) != nil
}

func parseLANInvite(_ value: String) -> (server: String, invite: String)? {
    let pattern = #"^growtopia-lan://([0-9.]+)/([0-9a-f]{64})$"#
    guard let expression = try? NSRegularExpression(pattern: pattern),
          let match = expression.firstMatch(in: value, range: NSRange(value.startIndex..., in: value)),
          let serverRange = Range(match.range(at: 1), in: value), let inviteRange = Range(match.range(at: 2), in: value),
          validIPv4(String(value[serverRange])), validLANInvite(String(value[inviteRange])) else { return nil }
    return (String(value[serverRange]), String(value[inviteRange]))
}

enum SessionMode: Equatable {
    case local
    case hostLAN
    case joinLAN(server: String, invite: String)
}

// Owns only the runner it spawned. The runner's traps stop its exact server
// and client children; nothing is ever killed by name.
final class GameSession {
    private(set) var process: Process?
    private var output: FileHandle?
    func start(configuration: LauncherConfiguration, mode: SessionMode = .local,
               finished: @escaping (Int32) -> Void) throws {
        guard process == nil else { throw failure("A game session is already running.") }
        let log = configuration.sessionLog
        try FileManager.default.createDirectory(at: log.deletingLastPathComponent(), withIntermediateDirectories: true)
        if !FileManager.default.fileExists(atPath: log.path) {
            guard FileManager.default.createFile(atPath: log.path, contents: nil, attributes: [.posixPermissions: 0o600])
            else { throw failure("Could not create the game log.") }
        }
        let handle = try FileHandle(forWritingTo: log)
        try handle.truncate(atOffset: 0)
        let child = Process()
        child.executableURL = URL(fileURLWithPath: "/bin/zsh")
        switch mode {
        case .local: child.arguments = [configuration.runner.path]
        case .hostLAN: child.arguments = [configuration.runner.path, "--lan"]
        case .joinLAN(let server, let invite):
            guard validIPv4(server), validLANInvite(invite) else { throw failure("The LAN invite is not valid.") }
            child.arguments = [configuration.lanJoiner.path, "--server", server, "--invite", invite]
        }
        child.currentDirectoryURL = configuration.root
        child.environment = configuration.environment
        child.standardInput = FileHandle.nullDevice
        child.standardOutput = handle
        child.standardError = handle
        child.terminationHandler = { [weak self] ended in
            DispatchQueue.main.async {
                try? self?.output?.close()
                self?.output = nil
                self?.process = nil
                finished(ended.terminationStatus)
            }
        }
        output = handle
        process = child
        do { try child.run() }
        catch {
            process = nil; output = nil; try? handle.close()
            throw error
        }
    }
    func stop() { if let process, process.isRunning { process.terminate() } }
}

final class LauncherDelegate: NSObject, NSApplicationDelegate {
    private var window: NSWindow!
    private let play = NSButton(title: "Play", target: nil, action: nil)
    private let stop = NSButton(title: "Stop", target: nil, action: nil)
    private let joinLAN = NSButton(title: "Join a Friend…", target: nil, action: nil)
    private let copyLANInvite = NSButton(title: "Copy Invite", target: nil, action: nil)
    private let hostLAN = NSButton(checkboxWithTitle: "Let friends on my network join", target: nil, action: nil)
    private let status = NSTextField(wrappingLabelWithString: "Starting…")
    private let progress = NSProgressIndicator()
    private let session = GameSession()
    private var configuration: LauncherConfiguration?
    private var timer: Timer?
    private var stopping = false
    private var quitting = false
    private var restartMode: SessionMode?
    private var lanShareText: String?
    private var preparing = false

    func applicationDidFinishLaunching(_ notification: Notification) {
        buildMenu()
        buildWindow()
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        do {
            let config = try LauncherConfiguration.load()
            configuration = config
            guard checkLocation() else { return }
            prepareAndPlay(.local)
        } catch { showProblem(error.localizedDescription) }
    }

    private func buildMenu() {
        let menu = NSMenu(), appMenu = NSMenu()
        let entry = NSMenuItem(); entry.submenu = appMenu; menu.addItem(entry)
        appMenu.addItem(withTitle: "About Growtopia Offline", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "Show Logs", action: #selector(showLogs), keyEquivalent: "l").target = self
        appMenu.addItem(withTitle: "Show Saved Data", action: #selector(showData), keyEquivalent: "").target = self
        appMenu.addItem(withTitle: "Reset a GrowID Password…", action: #selector(resetPassword), keyEquivalent: "").target = self
        appMenu.addItem(.separator())
        appMenu.addItem(withTitle: "Quit Growtopia Offline", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        let editMenu = NSMenu(title: "Edit")
        let editEntry = NSMenuItem(title: "Edit", action: nil, keyEquivalent: "")
        editEntry.submenu = editMenu
        menu.addItem(editEntry)
        editMenu.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        editMenu.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        editMenu.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        editMenu.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        NSApp.mainMenu = menu
    }

    private func buildWindow() {
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 460, height: 250),
                          styleMask: [.titled, .closable, .miniaturizable], backing: .buffered, defer: false)
        window.title = "Growtopia Offline"
        window.isReleasedWhenClosed = false
        window.center()
        let title = NSTextField(labelWithString: "Growtopia Offline")
        title.font = .systemFont(ofSize: 24, weight: .bold)
        status.textColor = .secondaryLabelColor
        status.font = .systemFont(ofSize: 13)
        status.setAccessibilityRole(.staticText)
        progress.style = .spinning
        progress.controlSize = .small
        progress.isDisplayedWhenStopped = false
        hostLAN.state = UserDefaults.standard.bool(forKey: "HostLAN") ? .on : .off
        hostLAN.target = self; hostLAN.action = #selector(toggleLAN)
        play.target = self; play.action = #selector(playGame)
        play.bezelStyle = .rounded; play.keyEquivalent = "\r"; play.isEnabled = false
        stop.target = self; stop.action = #selector(stopGame)
        stop.bezelStyle = .rounded; stop.isEnabled = false
        joinLAN.target = self; joinLAN.action = #selector(joinFriend)
        joinLAN.bezelStyle = .rounded; joinLAN.isEnabled = false
        copyLANInvite.target = self; copyLANInvite.action = #selector(copyInvite)
        copyLANInvite.bezelStyle = .rounded; copyLANInvite.isHidden = true
        let statusRow = NSStackView(views: [progress, status]); statusRow.spacing = 8; statusRow.alignment = .top
        let lanRow = NSStackView(views: [hostLAN, copyLANInvite]); lanRow.spacing = 10
        let spacer = NSView()
        spacer.setContentHuggingPriority(.defaultLow, for: .horizontal)
        let buttons = NSStackView(views: [joinLAN, spacer, stop, play]); buttons.spacing = 10
        let content = NSStackView(views: [title, statusRow, lanRow, buttons])
        content.orientation = .vertical; content.alignment = .leading; content.spacing = 18
        content.translatesAutoresizingMaskIntoConstraints = false
        window.contentView!.addSubview(content)
        NSLayoutConstraint.activate([
            content.leadingAnchor.constraint(equalTo: window.contentView!.leadingAnchor, constant: 26),
            content.trailingAnchor.constraint(equalTo: window.contentView!.trailingAnchor, constant: -26),
            content.topAnchor.constraint(equalTo: window.contentView!.topAnchor, constant: 24),
            statusRow.widthAnchor.constraint(equalTo: content.widthAnchor),
            buttons.widthAnchor.constraint(equalTo: content.widthAnchor),
        ])
    }

    // Unsigned downloads run from a randomized read-only copy until they are
    // moved; quarantine would also block the bundled helpers.
    private func checkLocation() -> Bool {
        guard let configuration, configuration.packaged else { return true }
        let bundlePath = Bundle.main.bundlePath
        if bundlePath.contains("/AppTranslocation/") {
            showProblem("Move Growtopia Offline to your Applications folder (drag it there in Finder), then open it again.")
            return false
        }
        _ = configuration.run(URL(fileURLWithPath: "/usr/bin/xattr"), ["-dr", "com.apple.quarantine", bundlePath])
        return true
    }

    private func setBusy(_ busy: Bool, _ message: String) {
        status.stringValue = message
        if busy { progress.startAnimation(nil) } else { progress.stopAnimation(nil) }
    }

    private func showProblem(_ message: String) {
        setBusy(false, message)
        play.isEnabled = configuration != nil && session.process == nil && !preparing
        stop.isEnabled = session.process != nil
        joinLAN.isEnabled = play.isEnabled
    }

    private func updateControls() {
        let running = session.process != nil
        play.isEnabled = !running && !preparing && configuration != nil
        stop.isEnabled = running
        joinLAN.isEnabled = !running && !preparing && configuration != nil
        copyLANInvite.isHidden = lanShareText == nil
    }

    // Checks the installed client and downloads first-run data off the main
    // thread, then starts the session.
    private func prepareAndPlay(_ requested: SessionMode) {
        guard let configuration, session.process == nil, !preparing else { return }
        let mode: SessionMode = requested == .local && hostLAN.state == .on ? .hostLAN : requested
        preparing = true
        updateControls()
        setBusy(true, "Looking for Growtopia…")
        DispatchQueue.global(qos: .userInitiated).async {
            let (found, _) = configuration.run(configuration.finder, [])
            guard found == 0 else {
                DispatchQueue.main.async { self.preparing = false; self.clientMissing() }
                return
            }
            DispatchQueue.main.async { self.setBusy(true, "Preparing game data…") }
            let (setupStatus, setupOutput) = configuration.run(configuration.node, [configuration.setup.path]) { line in
                let text = line.replacingOccurrences(of: "[setup] ", with: "")
                DispatchQueue.main.async { self.status.stringValue = text.prefix(1).uppercased() + text.dropFirst() }
            }
            DispatchQueue.main.async {
                self.preparing = false
                guard setupStatus == 0 else {
                    let detail = setupOutput.split(separator: "\n").last.map(String.init) ?? ""
                    self.showProblem(detail.replacingOccurrences(of: "[setup] ", with: ""))
                    return
                }
                self.startSession(mode)
            }
        }
    }

    private func clientMissing() {
        showProblem("Growtopia isn't installed. Install it from growtopiagame.com, then press Play.")
        let alert = NSAlert()
        alert.messageText = "Growtopia is needed"
        alert.informativeText = "Growtopia Offline uses the official Growtopia app for macOS. Download it from growtopiagame.com, move it to your Applications folder, then press Play."
        alert.addButton(withTitle: "Open growtopiagame.com")
        alert.addButton(withTitle: "Not Now")
        if alert.runModal() == .alertFirstButtonReturn, let url = URL(string: "https://growtopiagame.com") {
            NSWorkspace.shared.open(url)
        }
    }

    private func clientBlocked() {
        showProblem("macOS blocked Growtopia from opening. Open Growtopia once to allow it in Privacy & Security, then press Play.")
        let alert = NSAlert()
        alert.messageText = "Allow Growtopia to open"
        alert.informativeText = "macOS hasn't approved the official Growtopia app yet. Open Growtopia once from Applications (then click Open Anyway in System Settings → Privacy & Security if prompted), close it, and press Play again."
        alert.addButton(withTitle: "Show Growtopia")
        alert.addButton(withTitle: "Open Privacy & Security")
        alert.addButton(withTitle: "Not Now")
        switch alert.runModal() {
        case .alertFirstButtonReturn:
            if let configuration {
                let (found, path) = configuration.run(configuration.finder, [])
                let trimmed = path.trimmingCharacters(in: .whitespacesAndNewlines)
                if found == 0, !trimmed.isEmpty {
                    NSWorkspace.shared.activateFileViewerSelecting([URL(fileURLWithPath: trimmed)])
                }
            }
        case .alertSecondButtonReturn:
            if let url = URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy") {
                NSWorkspace.shared.open(url)
            }
        default:
            break
        }
    }

    private func startSession(_ mode: SessionMode) {
        guard let configuration else { return }
        stopping = false
        lanShareText = nil
        switch mode {
        case .joinLAN: setBusy(true, "Joining your friend's game…")
        case .hostLAN: setBusy(true, "Starting your game for friends on this network…")
        case .local: setBusy(true, "Starting the game…")
        }
        do {
            try session.start(configuration: configuration, mode: mode) { [weak self] code in self?.finished(code, mode: mode) }
        } catch { showProblem(error.localizedDescription); return }
        updateControls()
        timer = Timer.scheduledTimer(withTimeInterval: 0.5, repeats: true) { [weak self] _ in
            guard let self, !self.stopping,
                  let text = try? String(contentsOf: configuration.sessionLog, encoding: .utf8) else { return }
            if text.contains("launching the inspected original client") || text.contains("[offline-lab] joining") {
                self.setBusy(false, mode == .hostLAN && self.lanShareText == nil
                    ? "Playing. Friends on your network can join with your invite."
                    : "Playing. Close Growtopia to finish.")
            }
            if self.lanShareText == nil,
               let match = text.range(of: #"LAN host: ([0-9.]+); invitation: ([0-9a-f]{64})"#, options: .regularExpression) {
                let fields = String(text[match]).replacingOccurrences(of: "LAN host: ", with: "").components(separatedBy: "; invitation: ")
                if fields.count == 2, validIPv4(fields[0]) {
                    self.lanShareText = "growtopia-lan://\(fields[0])/\(fields[1])"
                    self.updateControls()
                    self.setBusy(false, "Playing on \(fields[0]). Copy the invite and send it to a friend on this network.")
                }
            }
        }
    }

    @objc private func playGame() { prepareAndPlay(.local) }

    @objc private func toggleLAN() {
        UserDefaults.standard.set(hostLAN.state == .on, forKey: "HostLAN")
        guard session.process != nil else { return }
        let alert = NSAlert()
        alert.messageText = hostLAN.state == .on ? "Open your game to friends?" : "Stop sharing your game?"
        alert.informativeText = "Growtopia restarts to apply this. Your progress is saved."
        alert.addButton(withTitle: "Restart Now")
        alert.addButton(withTitle: "Later")
        if alert.runModal() == .alertFirstButtonReturn {
            restartMode = hostLAN.state == .on ? .hostLAN : .local
            stopGame()
        }
    }

    @objc private func joinFriend() {
        guard configuration != nil, session.process == nil else { return }
        let alert = NSAlert()
        alert.messageText = "Join a friend's game"
        alert.informativeText = "Paste the invite your friend copied from Growtopia Offline. You'll log in with a GrowID on their server."
        alert.addButton(withTitle: "Join")
        alert.addButton(withTitle: "Cancel")
        let field = NSTextField(frame: NSRect(x: 0, y: 0, width: 360, height: 24))
        field.placeholderString = "growtopia-lan://192.168.1.20/…"
        if let pasted = NSPasteboard.general.string(forType: .string), parseLANInvite(pasted.trimmingCharacters(in: .whitespacesAndNewlines)) != nil {
            field.stringValue = pasted.trimmingCharacters(in: .whitespacesAndNewlines)
        }
        alert.accessoryView = field
        guard alert.runModal() == .alertFirstButtonReturn else { return }
        guard let invite = parseLANInvite(field.stringValue.trimmingCharacters(in: .whitespacesAndNewlines)) else {
            showProblem("That invite isn't valid. Ask your friend to copy it again.")
            return
        }
        prepareAndPlay(.joinLAN(server: invite.server, invite: invite.invite))
    }

    @objc private func copyInvite() {
        guard let lanShareText else { return }
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(lanShareText, forType: .string)
        status.stringValue = "Invite copied. Send it to a friend on this network."
    }

    @objc private func stopGame() {
        guard session.process != nil else { return }
        stopping = true; stop.isEnabled = false
        setBusy(true, "Closing the game and saving…")
        session.stop()
    }

    private func finished(_ code: Int32, mode: SessionMode) {
        timer?.invalidate(); timer = nil
        lanShareText = nil
        if quitting { NSApp.reply(toApplicationShouldTerminate: true); return }
        if let next = restartMode { restartMode = nil; updateControls(); prepareAndPlay(next); return }
        updateControls()
        if stopping && (code == 0 || code == 143) { setBusy(false, "Game closed. Your progress is saved."); return }
        switch code {
        case 0:
            NSApp.terminate(nil)   // the player closed Growtopia
        case 48:
            showProblem("Another Growtopia Offline game is already running on this Mac. Close it, then press Play.")
        case 77:
            clientBlocked()
        case 78:
            showProblem("This version of Growtopia isn't supported yet. Check for a Growtopia Offline update.")
        default:
            showProblem("The game stopped unexpectedly. Choose Show Logs from the menu for details, then press Play.")
        }
    }

    @objc private func showLogs() {
        guard let configuration else { return }
        let files = [configuration.serverLog, configuration.sessionLog].filter { FileManager.default.fileExists(atPath: $0.path) }
        if files.isEmpty { NSWorkspace.shared.open(configuration.logs) }
        else { NSWorkspace.shared.activateFileViewerSelecting(files) }
    }

    // For the host: a player who forgot their password gets a new random one.
    @objc private func resetPassword() {
        guard let configuration else { return }
        let alert = NSAlert()
        alert.messageText = "Reset a GrowID password"
        alert.informativeText = "Enter the player's GrowID. They get a new random password, and their saved logins are signed out."
        alert.addButton(withTitle: "Reset")
        alert.addButton(withTitle: "Cancel")
        let field = NSTextField(frame: NSRect(x: 0, y: 0, width: 260, height: 24))
        field.placeholderString = "GrowID"
        alert.accessoryView = field
        alert.window.initialFirstResponder = field
        guard alert.runModal() == .alertFirstButtonReturn else { return }
        let name = field.stringValue.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !name.isEmpty else { return }
        let tool = configuration.root.appendingPathComponent("tools/growid.mjs")
        let (code, output) = configuration.run(configuration.node, [tool.path, "reset-password", name])
        let result = NSAlert()
        if code == 0, let line = output.split(separator: "\n").first(where: { $0.hasPrefix("New password for ") }) {
            let password = String(line.split(separator: ":").last ?? "").trimmingCharacters(in: .whitespaces)
            result.messageText = "New password for \(name)"
            result.informativeText = "\(password)\n\nIt has been copied. Give it to the player; they can log in with it right away."
            NSPasteboard.general.clearContents()
            NSPasteboard.general.setString(password, forType: .string)
        } else {
            result.alertStyle = .warning
            result.messageText = "Couldn't reset the password"
            result.informativeText = output.trimmingCharacters(in: .whitespacesAndNewlines)
        }
        result.runModal()
    }

    @objc private func showData() {
        guard let configuration else { return }
        NSWorkspace.shared.open(configuration.packaged ? configuration.home : configuration.home.appendingPathComponent("data"))
    }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        guard session.process != nil else { return .terminateNow }
        quitting = true; stopGame(); return .terminateLater
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        window.makeKeyAndOrderFront(nil); return true
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        session.process == nil
    }
}

// Headless entry points run before NSApplication exists. They never launch
// Growtopia, play audio or show windows.
func selfTest() throws {
    guard validIPv4("192.168.1.20"), !validIPv4("999.1.1.1"), !validIPv4("224.0.0.1"),
          validLANInvite(String(repeating: "a", count: 64)),
          !validLANInvite(String(repeating: "z", count: 64)),
          parseLANInvite("growtopia-lan://10.0.0.2/" + String(repeating: "b", count: 64))?.server == "10.0.0.2",
          parseLANInvite("growtopia-lan://10.0.0.2/short") == nil else { throw failure("LAN validation failed") }
    let root = FileManager.default.temporaryDirectory.appendingPathComponent("offline launcher test \(UUID().uuidString)")
    defer { try? FileManager.default.removeItem(at: root) }
    try FileManager.default.createDirectory(at: root.appendingPathComponent("tools"), withIntermediateDirectories: true)
    let runner = root.appendingPathComponent("tools/run-offline-lab.sh")
    try """
    trap 'printf stopped > stopped.txt; exit 143' TERM
    printf '%s\\n' "${1:-local}" "$GROWTOPIA_OFFLINE_HOME" > arguments.txt
    while true; do /bin/sleep 0.05; done
    """.write(to: runner, atomically: true, encoding: .utf8)
    let config = LauncherConfiguration(root: root, node: URL(fileURLWithPath: "/usr/bin/true"),
                                       home: root.appendingPathComponent("home dir"), logs: root.appendingPathComponent("logs"), packaged: true)
    let session = GameSession()
    var completed: Int32?
    try session.start(configuration: config, mode: .hostLAN) { completed = $0 }
    defer { session.stop() }
    var duplicateRejected = false
    do { try session.start(configuration: config) { _ in } } catch { duplicateRejected = true }
    guard duplicateRejected else { throw failure("Duplicate launch was allowed") }
    let deadline = Date().addingTimeInterval(5)
    let arguments = root.appendingPathComponent("arguments.txt")
    while !FileManager.default.fileExists(atPath: arguments.path) && Date() < deadline { Thread.sleep(forTimeInterval: 0.02) }
    Thread.sleep(forTimeInterval: 0.1)
    guard try String(contentsOf: arguments, encoding: .utf8) == "--lan\n\(config.home.path)\n" else { throw failure("Arguments or environment lost") }
    session.stop()
    while completed == nil && Date() < deadline { RunLoop.main.run(until: Date().addingTimeInterval(0.05)) }
    guard completed == 143, session.process == nil, FileManager.default.fileExists(atPath: root.appendingPathComponent("stopped.txt").path)
        else { throw failure("Session shutdown failed") }
    try "printf 'fixture busy\\n'; exit 48\n".write(to: runner, atomically: true, encoding: .utf8)
    completed = nil
    try session.start(configuration: config) { completed = $0 }
    let restartDeadline = Date().addingTimeInterval(5)
    while completed == nil && Date() < restartDeadline { RunLoop.main.run(until: Date().addingTimeInterval(0.05)) }
    guard completed == 48, session.process == nil,
          try String(contentsOf: config.sessionLog, encoding: .utf8) == "fixture busy\n"
        else { throw failure("Restart, log redirection or failure status handling failed") }
    try "printf 'blocked by macOS\\n'; exit 77\n".write(to: runner, atomically: true, encoding: .utf8)
    completed = nil
    try session.start(configuration: config) { completed = $0 }
    let blockedDeadline = Date().addingTimeInterval(5)
    while completed == nil && Date() < blockedDeadline { RunLoop.main.run(until: Date().addingTimeInterval(0.05)) }
    guard completed == 77, session.process == nil,
          try String(contentsOf: config.sessionLog, encoding: .utf8) == "blocked by macOS\n"
        else { throw failure("Gatekeeper-blocked exit status handling failed") }
    print("PASS: LAN invite validation, spaced paths, duplicate launch rejection, home environment, graceful shutdown, restart and failure exit codes. No GUI or audio.")
}

func makeIcon(_ path: String) throws {
    let size = 1024
    guard let context = CGContext(data: nil, width: size, height: size, bitsPerComponent: 8, bytesPerRow: 0,
                                  space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { throw failure("Icon context failed") }
    context.setFillColor(CGColor(red: 0.08, green: 0.23, blue: 0.20, alpha: 1))
    context.addPath(CGPath(roundedRect: CGRect(x: 40, y: 40, width: 944, height: 944), cornerWidth: 210, cornerHeight: 210, transform: nil)); context.fillPath()
    // Original geometric artwork: a grassy tile with an offline gem.
    context.setFillColor(CGColor(red: 0.57, green: 0.35, blue: 0.21, alpha: 1)); context.fill(CGRect(x: 230, y: 225, width: 564, height: 410))
    context.setFillColor(CGColor(red: 0.40, green: 0.82, blue: 0.38, alpha: 1)); context.fill(CGRect(x: 230, y: 580, width: 564, height: 115))
    context.setFillColor(CGColor(red: 1, green: 0.80, blue: 0.32, alpha: 1))
    context.move(to: CGPoint(x: 512, y: 390)); context.addLine(to: CGPoint(x: 660, y: 545)); context.addLine(to: CGPoint(x: 600, y: 615)); context.addLine(to: CGPoint(x: 424, y: 615)); context.addLine(to: CGPoint(x: 364, y: 545)); context.closePath(); context.fillPath()
    guard let image = context.makeImage(), let dest = CGImageDestinationCreateWithURL(URL(fileURLWithPath: path) as CFURL, UTType.png.identifier as CFString, 1, nil) else { throw failure("Icon output failed") }
    CGImageDestinationAddImage(dest, image, nil)
    guard CGImageDestinationFinalize(dest) else { throw failure("Icon write failed") }
}

do {
    let args = Array(CommandLine.arguments.dropFirst()).filter { !$0.hasPrefix("-psn_") }
    if args == ["--self-test"] { try selfTest() }
    else if args == ["--check-installation"] {
        let config = try LauncherConfiguration.load()
        let (found, path) = config.run(config.finder, [])
        print("PASS: launcher files and Node found (\(config.packaged ? "packaged" : "development") build); data in \(config.home.path).")
        print(found == 0 ? "Growtopia client: \(path.trimmingCharacters(in: .whitespacesAndNewlines))" : "Growtopia client: not installed")
    } else if args.count == 2 && args[0] == "--make-icon" { try makeIcon(args[1]) }
    else if args.isEmpty {
        let app = NSApplication.shared
        let delegate = LauncherDelegate()
        app.setActivationPolicy(.regular); app.delegate = delegate
        withExtendedLifetime(delegate) { app.run() }
    } else { throw failure("Unknown launcher option") }
} catch { fputs("\(error.localizedDescription)\n", stderr); exit(1) }
