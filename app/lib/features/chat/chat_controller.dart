import 'dart:async';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../ui/theme/motion.dart';
import '../auth/auth_provider.dart';

class ChatTurn {
  const ChatTurn({
    required this.id,
    required this.isUser,
    required this.text,
  });

  final String id;
  final bool isUser;
  final String text;
}

// Reversed turn list + 33ms frame batching for zero-jump 120fps streaming.
class ChatController extends Notifier<List<ChatTurn>> {
  String _pendingDelta = '';
  String? _activeSessionId;
  Timer? _batchTimer;
  StreamSubscription<dynamic>? _streamSub;

  @override
  List<ChatTurn> build() {
    ref.onDispose(() {
      _batchTimer?.cancel();
      _streamSub?.cancel();
    });
    return const <ChatTurn>[];
  }

  void resetConversation() {
    _batchTimer?.cancel();
    _streamSub?.cancel();
    _pendingDelta = '';
    _activeSessionId = null;
    state = const <ChatTurn>[];
  }

  void sendUserMessage(String raw, {String? fallbackReply}) {
    final text = raw.trim();
    if (text.isEmpty) return;
    final turn = ChatTurn(
      id: 'turn_${DateTime.now().microsecondsSinceEpoch}',
      isUser: true,
      text: text,
    );
    // Stored newest-first for ListView.builder(reverse: true)
    state = <ChatTurn>[turn, ...state];

    final session = ref.read(authProvider);
    if (!session.isAuthenticated) {
      if (fallbackReply != null && fallbackReply.isNotEmpty) {
        onStreamDelta(fallbackReply);
      }
      return;
    }

    unawaited(_startLiveStream(text, fallbackReply: fallbackReply));
  }

  Future<void> _startLiveStream(String input, {String? fallbackReply}) async {
    await _streamSub?.cancel();
    final session = ref.read(authProvider);
    final token = session.accessToken;
    if (token == null || token.isEmpty) return;

    final client = ref.read(hubRestClientProvider);
    var receivedAny = false;
    try {
      await for (final frame in client.streamResponses(
        accessToken: token,
        input: input,
        sessionId: _activeSessionId,
        tenantId: session.tenantId,
      )) {
        if (frame.sessionId.isNotEmpty) {
          _activeSessionId = frame.sessionId;
        }
        if (frame.type == 'response.output_text.delta' &&
            frame.delta != null &&
            frame.delta!.isNotEmpty) {
          receivedAny = true;
          onStreamDelta(frame.delta!);
        } else if (frame.type == 'response.completed') {
          _flushPendingDelta();
        }
      }
      _flushPendingDelta();
    } catch (_) {
      if (!receivedAny && fallbackReply != null && fallbackReply.isNotEmpty) {
        onStreamDelta(fallbackReply);
        _flushPendingDelta();
      }
    }
  }

  void onStreamDelta(String delta) {
    _pendingDelta += delta;
    _batchTimer ??= Timer(HubMotion.streamBatchWindow, _flushPendingDelta);
  }

  void _flushPendingDelta() {
    _batchTimer?.cancel();
    _batchTimer = null;
    if (_pendingDelta.isEmpty) return;
    final chunk = _pendingDelta;
    _pendingDelta = '';
    if (state.isNotEmpty && !state.first.isUser) {
      final head = state.first;
      state = <ChatTurn>[
        ChatTurn(id: head.id, isUser: false, text: head.text + chunk),
        ...state.skip(1),
      ];
    } else {
      state = <ChatTurn>[
        ChatTurn(
          id: 'stream_${DateTime.now().microsecondsSinceEpoch}',
          isUser: false,
          text: chunk,
        ),
        ...state,
      ];
    }
  }
}

final chatControllerProvider =
    NotifierProvider<ChatController, List<ChatTurn>>(ChatController.new);
