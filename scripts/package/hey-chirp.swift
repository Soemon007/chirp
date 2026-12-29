// Listens for “Hey Chirp” on a Mac. It writes what it hears to Chirp, which looks for the two commands and keeps nothing.
// Recognition happens on this Mac only: without an installed English model it stops, and never falls back to Apple's servers.
//   out: "ready", then "<turn>\t<words so far>"; before leaving: "no-speech-permission", "no-microphone", "no-dictation", "no-model" or "failed <why>"
//   in:  "next" starts a new turn; the end of the input means Chirp is gone
import AVFoundation
import Speech

func say(_ line: String) { FileHandle.standardOutput.write((line + "\n").data(using: .utf8)!) }
func leave(_ why: String) -> Never { say(why); exit(1) }

final class Listener {
  private let recognizer: SFSpeechRecognizer
  private let engine = AVAudioEngine()
  private let lock = NSLock()
  private var request: SFSpeechAudioBufferRecognitionRequest?
  private var task: SFSpeechRecognitionTask?
  private var turn = 0
  private var began = Date()
  private var heard = Date()
  private var failures = 0

  init(_ recognizer: SFSpeechRecognizer) { self.recognizer = recognizer }

  func take(_ buffer: AVAudioPCMBuffer) {
    lock.lock(); defer { lock.unlock() }
    request?.append(buffer)
  }

  func next() {
    turn += 1
    let mine = turn
    let fresh = SFSpeechAudioBufferRecognitionRequest()
    fresh.requiresOnDeviceRecognition = true
    fresh.shouldReportPartialResults = true
    fresh.taskHint = .search
    fresh.contextualStrings = ["Chirp", "Hey Chirp", "Hey Chirp, take a screenshot", "Hey Chirp, record a clip"]
    lock.lock(); let old = request; request = fresh; lock.unlock()
    old?.endAudio()
    task?.cancel()
    began = Date(); heard = began
    task = recognizer.recognitionTask(with: fresh) { [weak self] result, error in
      DispatchQueue.main.async {
        guard let self, mine == self.turn else { return }
        if let result {
          self.failures = 0
          self.heard = Date()
          say("\(mine)\t\(result.bestTranscription.formattedString.replacingOccurrences(of: "\n", with: " "))")
        }
        if let error {
          let problem = error as NSError
          if problem.domain == "kLSRErrorDomain" && problem.code == 201 || problem.localizedDescription.contains("Dictation") { leave("no-dictation") }
          // Silence ends a turn with an error as well. Only a run of quick ones means that it doesn't work.
          self.failures = Date().timeIntervalSince(self.began) < 2 ? self.failures + 1 : 0
          if self.failures > 5 { leave("failed \(error.localizedDescription)") }
        }
        if error != nil || result?.isFinal == true {
          DispatchQueue.main.asyncAfter(deadline: .now() + (error == nil ? 0 : 0.3)) { if mine == self.turn { self.next() } }
        }
      }
    }
  }

  /** A turn gets slow and heavy when it goes on. Start another in a quiet moment. */
  func tidy() {
    let age = Date().timeIntervalSince(began), quiet = Date().timeIntervalSince(heard)
    if age > 55 || (age > 20 && quiet > 2) { next() }
  }

  /** Follows the person to another microphone, such as headphones. */
  func start() {
    NotificationCenter.default.addObserver(forName: .AVAudioEngineConfigurationChange, object: engine, queue: .main) { [weak self] _ in
      guard let self else { return }
      self.engine.stop()
      self.engine.inputNode.removeTap(onBus: 0)
      self.listen()
    }
    listen()
  }

  private func listen() {
    let input = engine.inputNode
    let format = input.outputFormat(forBus: 0)
    if format.sampleRate == 0 || format.channelCount == 0 { leave("no-microphone") }
    input.installTap(onBus: 0, bufferSize: 2048, format: format) { [weak self] buffer, _ in self?.take(buffer) }
    engine.prepare()
    do { try engine.start() } catch { leave("no-microphone") }
  }

  /** For the test: a recording instead of the microphone, at the speed of speech. */
  func play(_ path: String) {
    guard let file = try? AVAudioFile(forReading: URL(fileURLWithPath: path)) else { leave("failed no such recording") }
    Thread.detachNewThread {
      let step = AVAudioFrameCount(file.processingFormat.sampleRate / 10)
      while let buffer = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: step),
        (try? file.read(into: buffer, frameCount: step)) != nil, buffer.frameLength > 0 {
        self.take(buffer)
        Thread.sleep(forTimeInterval: 0.1)
      }
    }
  }
}

let recording = CommandLine.arguments.firstIndex(of: "--file").map { CommandLine.arguments[$0 + 1] }
var listener: Listener?

SFSpeechRecognizer.requestAuthorization { status in
  DispatchQueue.main.async {
    guard status == .authorized else { leave("no-speech-permission") }
    let recognizers = ["en-IN", "en-US", "en-GB"].compactMap { SFSpeechRecognizer(locale: Locale(identifier: $0)) }
    guard let recognizer = recognizers.first(where: { $0.supportsOnDeviceRecognition }) else { leave("no-model") }
    let mine = Listener(recognizer)
    listener = mine
    mine.next()
    if let recording { mine.play(recording) } else { mine.start() }
    Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { _ in mine.tidy() }
    // macOS says only after a moment that it won't listen, for instance because Dictation is off.
    DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { say("ready") }
  }
}

Thread.detachNewThread {
  while let line = readLine() { if line == "next" { DispatchQueue.main.async { listener?.next() } } }
  exit(0)
}
RunLoop.main.run()
