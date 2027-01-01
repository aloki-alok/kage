import AVFoundation
import Speech

setvbuf(stdout, nil, _IOLBF, 0)
let asked = CommandLine.arguments.count > 1 ? Locale(identifier: CommandLine.arguments[1]) : Locale.current
let indian = asked.identifier == "mul_IN" ? await SpeechTranscriber.supportedLocale(equivalentTo: Locale(identifier: "hi_IN")) : nil
let locale = await SpeechTranscriber.supportedLocale(equivalentTo: asked) ?? indian ?? Locale(identifier: "en_US")

func transcribe(_ path: String) async throws -> String {
  let transcriber = SpeechTranscriber(locale: locale, preset: .transcription)
  if let install = try await AssetInventory.assetInstallationRequest(supporting: [transcriber]) { try await install.downloadAndInstall() }
  let analyzer = SpeechAnalyzer(modules: [transcriber], options: .init(priority: .userInitiated, modelRetention: .processLifetime))
  let heard = Task {
    var text = ""
    for try await part in transcriber.results where part.isFinal { text += String(part.text.characters) }
    return text
  }
  try await analyzer.start(inputAudioFile: AVAudioFile(forReading: URL(fileURLWithPath: path)), finishAfterFile: true)
  return try await heard.value
}

func reply(_ fields: [String: String]) throws {
  print(String(decoding: try JSONSerialization.data(withJSONObject: fields), as: UTF8.self))
}

while let path = readLine() {
  do { try reply(["text": try await transcribe(path)]) } catch { try reply(["error": "\(error)"]) }
}
