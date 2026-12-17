import 'dart:convert';
import 'package:web_socket_channel/web_socket_channel.dart';
import '../models/frames.dart';

class HubWsClient {
  WebSocketChannel? _channel;

  Stream<ClientRealtimeFrame> connect(Uri wssUri) {
    final ch = WebSocketChannel.connect(wssUri);
    _channel = ch;
    return ch.stream.map((dynamic raw) {
      final decoded = jsonDecode(raw as String) as Map<String, dynamic>;
      return ClientRealtimeFrame.fromJson(decoded);
    });
  }

  Future<void> close() async {
    await _channel?.sink.close();
    _channel = null;
  }
}
