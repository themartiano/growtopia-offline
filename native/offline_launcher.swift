import Cocoa
import ImageIO
import UniformTypeIdentifiers

struct LauncherConfiguration {
    let root: URL
    let node: URL
    var runner: URL { root.appendingPathComponent("tools/run-offline-lab.sh") }
    var lanJoiner: URL { root.appendingPathComponent("tools/join-lan.sh") }
    var log: URL { root.appendingPathComponent("runtime/offline-launcher.log") }
    var environment: [String: String] {
        var env = ProcessInfo.processInfo.environment
        env["PATH"] = node.deletingLastPathComponent().path + ":/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
        env["DEVELOPER_DIR"] = "/Library/Developer/CommandLineTools"
        return env
    }
    static func load() throws -> LauncherConfiguration {
        guard let root = Bundle.main.object(forInfoDictionaryKey: "OfflineProjectRoot") as? String,
              let node = Bundle.main.object(forInfoDictionaryKey: "OfflineNodePath") as? String else {
            throw failure("The launcher needs to be rebuilt for this Mac.")
        }
        let config = LauncherConfiguration(root: URL(fileURLWithPath: root), node: URL(fileURLWithPath: node))
        for path in [config.runner.path, config.lanJoiner.path, config.node.path] {
            guard FileManager.default.isExecutableFile(atPath: path) else {
                throw failure("A required file is missing: \(path). Restore the project or rebuild the launcher.")
            }
        }
        return config
    }
    func profiles() throws -> [String] {
        let process = Process(), output = Pipe(), errors = Pipe()
        process.executableURL = node
        process.arguments = [root.appendingPathComponent("tools/select-local-profile.mjs").path, "--list-managed"]
        process.currentDirectoryURL = root
        process.environment = environment
        process.standardOutput = output
        process.standardError = errors
        try process.run()
        let data = output.fileHandleForReading.readDataToEndOfFile()
        process.waitUntilExit()
        guard process.terminationStatus == 0 else {
            let detail = String(data: errors.fileHandleForReading.readDataToEndOfFile(), encoding: .utf8) ?? ""
            throw failure("Could not read local players. \(detail)")
        }
        return try JSONDecoder().decode([String].self, from: data)
    }
    func manageProfile(_ operation: String, name: String) throws {
        let process = Process(), output = Pipe(), errors = Pipe()
        process.executableURL = node
        process.arguments = [root.appendingPathComponent("tools/manage-local-profile.mjs").path, operation, name]
        process.currentDirectoryURL = root
        process.environment = environment
        process.standardOutput = output
        process.standardError = errors
        try process.run()
        _ = output.fileHandleForReading.readDataToEndOfFile()
        process.waitUntilExit()
        guard process.terminationStatus == 0 else {
            let detail = String(data: errors.fileHandleForReading.readDataToEndOfFile(), encoding: .utf8) ?? ""
            throw failure("Could not update local player. \(detail)")
        }
    }
}

func failure(_ message: String) -> NSError {
    NSError(domain: "GrowtopiaOffline", code: 1, userInfo: [NSLocalizedDescriptionKey: message])
}

func validProfile(_ name: String) -> Bool {
    name.range(of: "^[A-Za-z0-9_-]{1,32}$", options: .regularExpression) != nil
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

enum SessionMode {
    case local
    case hostLAN
    case joinLAN(server: String, invite: String)
}

// Own only the runner we spawned. Its existing traps stop its precise server
// and client children; never kill processes by name or attach to another server.
final class GameSession {
    private(set) var process: Process?
    private var output: FileHandle?
    func start(configuration: LauncherConfiguration, profile: String, muted: Bool, mode: SessionMode = .local,
               finished: @escaping (Int32) -> Void) throws {
        guard process == nil, validProfile(profile) else { throw failure("Choose a valid local player before playing.") }
        try FileManager.default.createDirectory(at: configuration.log.deletingLastPathComponent(), withIntermediateDirectories: true)
        // Owner-only logs can contain local game/session diagnostics.
        if !FileManager.default.fileExists(atPath: configuration.log.path) {
            guard FileManager.default.createFile(atPath: configuration.log.path, contents: nil,
                attributes: [.posixPermissions: 0o600]) else { throw failure("Could not create the launch log.") }
        }
        let handle = try FileHandle(forWritingTo: configuration.log)
        try handle.truncate(atOffset: 0)
        let child = Process()
        child.executableURL = URL(fileURLWithPath: "/bin/zsh")
        switch mode {
        case .local:
            child.arguments = [configuration.runner.path, "--profile", profile]
        case .hostLAN:
            child.arguments = [configuration.runner.path, "--lan", "--profile", profile]
        case .joinLAN(let server, let invite):
            guard validIPv4(server), validLANInvite(invite) else { throw failure("The LAN server or invitation is invalid.") }
            child.arguments = [configuration.lanJoiner.path, "--server", server, "--invite", invite, "--profile", profile]
        }
        child.currentDirectoryURL = configuration.root
        var environment = configuration.environment
        environment["GROWTOPIA_OFFLINE_SILENT"] = muted ? "1" : "0"
        child.environment = environment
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
    private let profiles = NSComboBox()
    private let play = NSButton(title: "Play", target: nil, action: nil)
    private let stop = NSButton(title: "Stop", target: nil, action: nil)
    private let addPlayer = NSButton(title: "New Player…", target: nil, action: nil)
    private let deletePlayer = NSButton(title: "Delete Player…", target: nil, action: nil)
    private let joinLAN = NSButton(title: "Join Friend…", target: nil, action: nil)
    private let copyLANInvite = NSButton(title: "Copy LAN Invite", target: nil, action: nil)
    private let hostLAN = NSButton(checkboxWithTitle: "Host for friends on this network", target: nil, action: nil)
    private let mute = NSButton(checkboxWithTitle: "Mute game audio", target: nil, action: nil)
    private let status = NSTextField(wrappingLabelWithString: "Loading local players…")
    private let session = GameSession()
    private var configuration: LauncherConfiguration?
    private var timer: Timer?
    private var stopping = false
    private var quitting = false
    private var lanShareText: String?

    func applicationDidFinishLaunching(_ notification: Notification) {
        let menu = NSMenu(), appMenu = NSMenu()
        let entry = NSMenuItem(); entry.submenu = appMenu; menu.addItem(entry)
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
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 470, height: 430),
                          styleMask: [.titled, .closable, .miniaturizable], backing: .buffered, defer: false)
        window.title = "Growtopia Offline"
        window.isReleasedWhenClosed = false
        window.center()
        let title = NSTextField(labelWithString: "Your worlds. Offline.")
        title.font = .systemFont(ofSize: 25, weight: .bold)
        let subtitle = NSTextField(wrappingLabelWithString: "Choose a local player, or create a new one.")
        subtitle.textColor = .secondaryLabelColor
        profiles.isEditable = true
        profiles.completes = true
        profiles.placeholderString = "Local player name"
        profiles.setAccessibilityLabel("Local player")
        profiles.font = .systemFont(ofSize: 15)
        mute.state = UserDefaults.standard.bool(forKey: "MuteGameAudio") ? .on : .off
        play.target = self; play.action = #selector(playGame)
        play.bezelStyle = .rounded; play.keyEquivalent = "\r"; play.isEnabled = false
        stop.target = self; stop.action = #selector(stopGame)
        stop.bezelStyle = .rounded; stop.isEnabled = false
        addPlayer.target = self; addPlayer.action = #selector(createPlayer)
        addPlayer.bezelStyle = .rounded; addPlayer.isEnabled = false
        deletePlayer.target = self; deletePlayer.action = #selector(removePlayer)
        deletePlayer.bezelStyle = .rounded; deletePlayer.isEnabled = false
        joinLAN.target = self; joinLAN.action = #selector(joinFriend)
        joinLAN.bezelStyle = .rounded; joinLAN.isEnabled = false
        copyLANInvite.target = self; copyLANInvite.action = #selector(copyInvite)
        copyLANInvite.bezelStyle = .rounded; copyLANInvite.isEnabled = false
        let accountButtons = NSStackView(views: [addPlayer, deletePlayer]); accountButtons.spacing = 10
        let logs = NSButton(title: "Show Logs", target: self, action: #selector(showLogs))
        logs.bezelStyle = .rounded
        let buttons = NSStackView(views: [logs, copyLANInvite, joinLAN, stop, play]); buttons.spacing = 10
        status.textColor = .secondaryLabelColor
        status.font = .systemFont(ofSize: 12)
        status.setAccessibilityRole(.staticText)
        let content = NSStackView(views: [title, subtitle, profiles, accountButtons, mute, hostLAN, buttons, status])
        content.orientation = .vertical; content.alignment = .leading; content.spacing = 18
        content.translatesAutoresizingMaskIntoConstraints = false
        window.contentView!.addSubview(content)
        NSLayoutConstraint.activate([
            content.leadingAnchor.constraint(equalTo: window.contentView!.leadingAnchor, constant: 28),
            content.trailingAnchor.constraint(equalTo: window.contentView!.trailingAnchor, constant: -28),
            content.topAnchor.constraint(equalTo: window.contentView!.topAnchor, constant: 28),
            profiles.widthAnchor.constraint(equalTo: content.widthAnchor),
            status.widthAnchor.constraint(equalTo: content.widthAnchor),
            buttons.trailingAnchor.constraint(equalTo: content.trailingAnchor)
        ])
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        do { configuration = try LauncherConfiguration.load(); loadProfiles() }
        catch { status.stringValue = error.localizedDescription }
    }
    private func loadProfiles(select preferredName: String? = nil) {
        guard let configuration else { return }
        DispatchQueue.global(qos: .userInitiated).async {
            let result = Result { try configuration.profiles() }
            DispatchQueue.main.async {
                switch result {
                case .success(let names):
                    self.profiles.removeAllItems(); self.profiles.addItems(withObjectValues: names)
                    let candidate = preferredName ?? UserDefaults.standard.string(forKey: "LastPlayer") ?? ""
                    self.profiles.stringValue = names.first(where: { $0.caseInsensitiveCompare(candidate) == .orderedSame }) ?? names.first ?? ""
                    self.status.stringValue = "Ready. Your worlds and progress save automatically."
                    self.play.isEnabled = !names.isEmpty
                    self.joinLAN.isEnabled = !names.isEmpty
                    self.addPlayer.isEnabled = true; self.deletePlayer.isEnabled = !names.isEmpty
                case .failure(let error): self.status.stringValue = error.localizedDescription
                }
            }
        }
    }
    private func updatePlayer(_ operation: String, name: String) {
        guard let configuration, session.process == nil else { return }
        addPlayer.isEnabled = false; deletePlayer.isEnabled = false; play.isEnabled = false
        status.stringValue = operation == "--create" ? "Creating local player…" : "Archiving local player…"
        DispatchQueue.global(qos: .userInitiated).async {
            let result = Result { try configuration.manageProfile(operation, name: name) }
            DispatchQueue.main.async {
                switch result {
                case .success:
                    if operation == "--delete" { UserDefaults.standard.removeObject(forKey: "LastPlayer") }
                    self.loadProfiles(select: operation == "--create" ? name : nil)
                case .failure(let error):
                    self.status.stringValue = error.localizedDescription
                    self.addPlayer.isEnabled = true; self.deletePlayer.isEnabled = true; self.play.isEnabled = true; self.joinLAN.isEnabled = true
                }
            }
        }
    }
    @objc private func createPlayer() {
        guard session.process == nil else { return }
        let alert = NSAlert()
        alert.messageText = "Create a local player"
        alert.informativeText = "This player starts with a fresh backpack and profile. Worlds remain shared."
        alert.addButton(withTitle: "Create")
        alert.addButton(withTitle: "Cancel")
        let field = NSTextField(frame: NSRect(x: 0, y: 0, width: 280, height: 24))
        field.stringValue = profiles.stringValue
        field.placeholderString = "Player name"
        alert.accessoryView = field
        guard alert.runModal() == .alertFirstButtonReturn else { return }
        let name = field.stringValue.trimmingCharacters(in: .whitespacesAndNewlines)
        guard validProfile(name) else { status.stringValue = "Use 1–32 letters, numbers, underscores or hyphens."; return }
        updatePlayer("--create", name: name)
    }
    @objc private func removePlayer() {
        guard session.process == nil else { return }
        let name = profiles.stringValue.trimmingCharacters(in: .whitespacesAndNewlines)
        guard validProfile(name), profiles.objectValues.contains(where: { ($0 as? String)?.caseInsensitiveCompare(name) == .orderedSame }) else {
            status.stringValue = "Choose an existing player to delete."
            return
        }
        let alert = NSAlert()
        alert.alertStyle = .warning
        alert.messageText = "Delete \(name)?"
        alert.informativeText = "This player's saves will move to a private archive. Shared worlds stay in place. A new player with this name starts fresh and will not inherit old locks."
        alert.addButton(withTitle: "Delete Player")
        alert.addButton(withTitle: "Cancel")
        guard alert.runModal() == .alertFirstButtonReturn else { return }
        updatePlayer("--delete", name: name)
    }
    @objc private func playGame() {
        guard let configuration, session.process == nil else { return }
        let name = profiles.stringValue.trimmingCharacters(in: .whitespacesAndNewlines)
        guard validProfile(name) else {
            status.stringValue = "Use 1–32 letters, numbers, underscores or hyphens for your player name."
            window.makeFirstResponder(profiles); return
        }
        stopping = false
        status.stringValue = "Starting your local game…"
        do {
            try session.start(configuration: configuration, profile: name, muted: mute.state == .on,
                              mode: hostLAN.state == .on ? .hostLAN : .local) { [weak self] code in
                self?.finished(code)
            }
            profiles.isEnabled = false; mute.isEnabled = false; hostLAN.isEnabled = false; play.isEnabled = false; stop.isEnabled = true
            joinLAN.isEnabled = false
            addPlayer.isEnabled = false; deletePlayer.isEnabled = false
            UserDefaults.standard.set(name, forKey: "LastPlayer")
            UserDefaults.standard.set(mute.state == .on, forKey: "MuteGameAudio")
            timer = Timer.scheduledTimer(withTimeInterval: 0.5, repeats: true) { [weak self] _ in
                guard let self, !self.stopping,
                      let text = try? String(contentsOf: configuration.log, encoding: .utf8) else { return }
                if text.contains("launching the inspected original client") {
                    self.status.stringValue = "Game session active. Close the game to finish, or use Stop."
                }
                if let match = text.range(of: #"LAN host: ([0-9.]+); invitation: ([0-9a-f]{64})"#, options: .regularExpression) {
                    let fields = String(text[match]).replacingOccurrences(of: "LAN host: ", with: "").components(separatedBy: "; invitation: ")
                    if fields.count == 2 {
                        self.lanShareText = "growtopia-lan://\(fields[0])/\(fields[1])"
                        self.copyLANInvite.isEnabled = true
                        self.status.stringValue = "LAN game active at \(fields[0]). Copy the invite and send it to a friend on this network."
                    }
                }
            }
        } catch { status.stringValue = error.localizedDescription }
    }
    @objc private func joinFriend() {
        guard let configuration, session.process == nil else { return }
        let name = profiles.stringValue.trimmingCharacters(in: .whitespacesAndNewlines)
        guard validProfile(name) else { status.stringValue = "Choose a valid local player first."; return }
        let alert = NSAlert()
        alert.messageText = "Join a friend's LAN game"
        alert.informativeText = "Paste the invite your friend copied from Growtopia Offline."
        alert.addButton(withTitle: "Join")
        alert.addButton(withTitle: "Cancel")
        let field = NSTextField(frame: NSRect(x: 0, y: 0, width: 360, height: 24))
        field.placeholderString = "growtopia-lan://192.168.1.20/invite"
        alert.accessoryView = field
        guard alert.runModal() == .alertFirstButtonReturn else { return }
        let value = field.stringValue.trimmingCharacters(in: .whitespacesAndNewlines)
        let pattern = #"^growtopia-lan://([0-9.]+)/([0-9a-f]{64})$"#
        guard let expression = try? NSRegularExpression(pattern: pattern),
              let match = expression.firstMatch(in: value, range: NSRange(value.startIndex..., in: value)),
              let serverRange = Range(match.range(at: 1), in: value), let inviteRange = Range(match.range(at: 2), in: value),
              validIPv4(String(value[serverRange])), validLANInvite(String(value[inviteRange])) else {
            status.stringValue = "That LAN invite is not valid. Ask the host to copy it again."
            return
        }
        stopping = false
        status.stringValue = "Joining your friend's game…"
        do {
            try session.start(configuration: configuration, profile: name, muted: mute.state == .on,
                              mode: .joinLAN(server: String(value[serverRange]), invite: String(value[inviteRange]))) { [weak self] code in self?.finished(code) }
            profiles.isEnabled = false; mute.isEnabled = false; hostLAN.isEnabled = false
            play.isEnabled = false; joinLAN.isEnabled = false; stop.isEnabled = true
            addPlayer.isEnabled = false; deletePlayer.isEnabled = false
        } catch { status.stringValue = error.localizedDescription }
    }
    @objc private func copyInvite() {
        guard let lanShareText else { return }
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(lanShareText, forType: .string)
        status.stringValue = "LAN invite copied. Send it privately to a friend on this network."
    }
    @objc private func stopGame() {
        stopping = true; stop.isEnabled = false
        status.stringValue = "Closing the game and local server…"
        session.stop()
    }
    private func finished(_ code: Int32) {
        timer?.invalidate(); timer = nil
        if quitting { NSApp.reply(toApplicationShouldTerminate: true); return }
        profiles.isEnabled = true; mute.isEnabled = true; hostLAN.isEnabled = true; play.isEnabled = true; stop.isEnabled = false
        joinLAN.isEnabled = true; copyLANInvite.isEnabled = false; lanShareText = nil
        addPlayer.isEnabled = true; deletePlayer.isEnabled = true
        if stopping || code == 0 { status.stringValue = "Session finished. You can play again whenever you like." }
        else if code == 48 { status.stringValue = "Another local game session is already running. Close that session and try again." }
        else {
            status.stringValue = "The game couldn't start or stopped unexpectedly. Choose Show Logs for details, then try again."
        }
        // Do not steal focus when the game exits or a background launch fails.
    }
    @objc private func showLogs() {
        guard let configuration else { return }
        let files = [configuration.log, configuration.root.appendingPathComponent("runtime/offline-lab-server.log")]
            .filter { FileManager.default.fileExists(atPath: $0.path) }
        if files.isEmpty { NSWorkspace.shared.open(configuration.root.appendingPathComponent("runtime")) }
        else { NSWorkspace.shared.activateFileViewerSelecting(files) }
    }
    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        guard session.process != nil else { return .terminateNow }
        quitting = true; stopGame(); return .terminateLater
    }
    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        window.makeKeyAndOrderFront(nil); return true
    }
}

// Headless entry points run before NSApplication exists. They neither launch
// Growtopia nor play audio or show windows, including when checking the bundle.
func selfTest() throws {
    guard validProfile("Player_2-test"), !validProfile("bad;name"), !validProfile(""),
          !validProfile(String(repeating: "a", count: 33)) else { throw failure("Profile validation failed") }
    guard validIPv4("192.168.1.20"), !validIPv4("999.1.1.1"), !validIPv4("224.0.0.1"),
          validLANInvite(String(repeating: "a", count: 64)),
          !validLANInvite(String(repeating: "z", count: 64)) else { throw failure("LAN validation failed") }
    let root = FileManager.default.temporaryDirectory.appendingPathComponent("offline launcher test \(UUID().uuidString)")
    defer { try? FileManager.default.removeItem(at: root) }
    try FileManager.default.createDirectory(at: root.appendingPathComponent("tools"), withIntermediateDirectories: true)
    let runner = root.appendingPathComponent("tools/run-offline-lab.sh")
    try """
    trap 'printf stopped > stopped.txt; exit 143' TERM
    printf '%s\\n' "$1" "$2" "$GROWTOPIA_OFFLINE_SILENT" > arguments.txt
    while true; do /bin/sleep 0.05; done
    """.write(to: runner, atomically: true, encoding: .utf8)
    let session = GameSession(), config = LauncherConfiguration(root: root, node: URL(fileURLWithPath: "/usr/bin/true"))
    var completed: Int32?
    try session.start(configuration: config, profile: "Test_Player", muted: true) { completed = $0 }
    defer { session.stop() }
    var duplicateRejected = false
    do {
        try session.start(configuration: config, profile: "Duplicate", muted: false) { _ in }
    } catch { duplicateRejected = true }
    guard duplicateRejected else { throw failure("Duplicate launch was allowed") }
    let deadline = Date().addingTimeInterval(5)
    let arguments = root.appendingPathComponent("arguments.txt")
    while !FileManager.default.fileExists(atPath: arguments.path) && Date() < deadline { Thread.sleep(forTimeInterval: 0.02) }
    guard try String(contentsOf: arguments, encoding: .utf8) == "--profile\nTest_Player\n1\n" else { throw failure("Arguments or mute setting lost") }
    session.stop()
    while completed == nil && Date() < deadline { RunLoop.main.run(until: Date().addingTimeInterval(0.05)) }
    guard completed == 143, session.process == nil, FileManager.default.fileExists(atPath: root.appendingPathComponent("stopped.txt").path)
        else { throw failure("Session shutdown failed") }
    // The session can restart after cleanup and preserves failure exit codes.
    try "printf 'fixture busy\\n'; exit 48\n".write(to: runner, atomically: true, encoding: .utf8)
    completed = nil
    try session.start(configuration: config, profile: "Second", muted: false) { completed = $0 }
    let restartDeadline = Date().addingTimeInterval(5)
    while completed == nil && Date() < restartDeadline { RunLoop.main.run(until: Date().addingTimeInterval(0.05)) }
    guard completed == 48, session.process == nil,
          try String(contentsOf: config.log, encoding: .utf8) == "fixture busy\n"
        else { throw failure("Restart, log redirection or failure status handling failed") }
    print("PASS: profile validation, spaced paths, duplicate launch rejection, mute environment, graceful shutdown, restart and failure exit codes. No GUI or audio.")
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
    let args = Array(CommandLine.arguments.dropFirst())
    if args == ["--self-test"] { try selfTest() }
    else if args == ["--check-installation"] {
        let config = try LauncherConfiguration.load()
        let names = try config.profiles()
        print("PASS: project and Node found; \(names.count) local player(s) available. No game launched.")
    } else if args.count == 2 && args[0] == "--make-icon" { try makeIcon(args[1]) }
    else if args.isEmpty {
        let app = NSApplication.shared
        let delegate = LauncherDelegate()
        app.setActivationPolicy(.regular); app.delegate = delegate
        withExtendedLifetime(delegate) { app.run() }
    } else { throw failure("Unknown launcher option") }
} catch { fputs("\(error.localizedDescription)\n", stderr); exit(1) }
