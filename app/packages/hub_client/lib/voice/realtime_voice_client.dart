// Pure Dart voice streaming session coordinator (no Flutter UI dependencies).
class RealtimeVoiceClient {
  bool _recording = false;

  bool get isRecording => _recording;

  void markStarted() {
    _recording = true;
  }

  void markStopped() {
    _recording = false;
  }
}
