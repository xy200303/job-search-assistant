class EventSubject {
  const EventSubject({
    required this.entityType,
    required this.entityId,
    required this.entityName,
  });

  final String entityType;
  final String entityId;
  final String entityName;

  factory EventSubject.fromJson(Map<String, dynamic> json) {
    return EventSubject(
      entityType: json['entity_type'] as String,
      entityId: json['entity_id'] as String,
      entityName: json['entity_name'] as String,
    );
  }
}

class HubProactiveEventEnvelope {
  const HubProactiveEventEnvelope({
    required this.specVersion,
    required this.eventId,
    required this.traceId,
    required this.idempotencyKey,
    required this.source,
    required this.type,
    required this.occurredAt,
    required this.tenantId,
    required this.severity,
    required this.deliveryHint,
    required this.subject,
    required this.summary,
    required this.payload,
    this.orgUnitId,
    this.suggestedMcpServers = const <String>[],
    this.targetRoles = const <String>[],
    this.ttlSeconds,
  });

  final String specVersion;
  final String eventId;
  final String traceId;
  final String idempotencyKey;
  final String source;
  final String type;
  final String occurredAt;
  final String tenantId;
  final String? orgUnitId;
  final String severity;
  final String deliveryHint;
  final EventSubject subject;
  final String summary;
  final Map<String, dynamic> payload;
  final List<String> suggestedMcpServers;
  final List<String> targetRoles;
  final int? ttlSeconds;

  factory HubProactiveEventEnvelope.fromJson(Map<String, dynamic> json) {
    return HubProactiveEventEnvelope(
      specVersion: json['specversion'] as String,
      eventId: json['event_id'] as String,
      traceId: json['trace_id'] as String,
      idempotencyKey: json['idempotency_key'] as String,
      source: json['source'] as String,
      type: json['type'] as String,
      occurredAt: json['occurred_at'] as String,
      tenantId: json['tenant_id'] as String,
      orgUnitId: json['org_unit_id'] as String?,
      severity: json['severity'] as String,
      deliveryHint: json['delivery_hint'] as String,
      subject: EventSubject.fromJson(Map<String, dynamic>.from(json['subject'] as Map)),
      summary: json['summary'] as String,
      payload: Map<String, dynamic>.from(json['payload'] as Map),
      suggestedMcpServers: List<String>.from((json['suggested_mcp_servers'] as List?) ?? const <String>[]),
      targetRoles: List<String>.from((json['target_roles'] as List?) ?? const <String>[]),
      ttlSeconds: json['ttl_seconds'] as int?,
    );
  }
}
