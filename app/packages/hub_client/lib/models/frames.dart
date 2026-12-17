class ClientRealtimeItem {
  const ClientRealtimeItem({
    required this.id,
    required this.type,
    this.sourceKind,
    this.sourceLabel,
    this.name,
    this.title,
  });

  final String id;
  final String type;
  final String? sourceKind;
  final String? sourceLabel;
  final String? name;
  final String? title;

  factory ClientRealtimeItem.fromJson(Map<String, dynamic> json) {
    return ClientRealtimeItem(
      id: json['id'] as String,
      type: json['type'] as String,
      sourceKind: json['source_kind'] as String?,
      sourceLabel: json['source_label'] as String?,
      name: json['name'] as String?,
      title: json['title'] as String?,
    );
  }
}

class ClientRealtimeFrame {
  const ClientRealtimeFrame({
    required this.channel,
    required this.traceId,
    required this.streamId,
    required this.sessionId,
    required this.sequenceNumber,
    required this.type,
    this.delta,
    this.item,
  });

  final String channel;
  final String traceId;
  final String streamId;
  final String sessionId;
  final int sequenceNumber;
  final String type;
  final String? delta;
  final ClientRealtimeItem? item;

  factory ClientRealtimeFrame.fromJson(Map<String, dynamic> json) {
    final rawItem = json['item'];
    return ClientRealtimeFrame(
      channel: json['channel'] as String,
      traceId: json['trace_id'] as String,
      streamId: json['stream_id'] as String,
      sessionId: json['session_id'] as String,
      sequenceNumber: json['sequence_number'] as int,
      type: json['type'] as String,
      delta: json['delta'] as String?,
      item: rawItem is Map<String, dynamic> ? ClientRealtimeItem.fromJson(rawItem) : null,
    );
  }
}

class DesktopBridgeFrame {
  const DesktopBridgeFrame({
    required this.type,
    required this.traceId,
    required this.callId,
    required this.sessionId,
    required this.toolName,
    required this.arguments,
    required this.timeoutMs,
    this.confirmTicketId,
  });

  final String type;
  final String traceId;
  final String callId;
  final String sessionId;
  final String toolName;
  final Map<String, dynamic> arguments;
  final String? confirmTicketId;
  final int timeoutMs;

  factory DesktopBridgeFrame.fromJson(Map<String, dynamic> json) {
    return DesktopBridgeFrame(
      type: json['type'] as String,
      traceId: json['trace_id'] as String,
      callId: json['call_id'] as String,
      sessionId: json['session_id'] as String,
      toolName: json['tool_name'] as String,
      arguments: Map<String, dynamic>.from(json['arguments'] as Map),
      confirmTicketId: json['confirm_ticket_id'] as String?,
      timeoutMs: json['timeout_ms'] as int,
    );
  }
}
