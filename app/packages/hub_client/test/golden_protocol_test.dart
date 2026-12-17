import 'dart:convert';
import 'dart:io';
import 'package:hub_client/hub_client.dart';
import 'package:test/test.dart';

void main() {
  test('Architecture Gate: hub_client contains zero package:flutter imports', () {
    final libDir = Directory('lib');
    final dartFiles = libDir
        .listSync(recursive: true)
        .whereType<File>()
        .where((f) => f.path.endsWith('.dart'));

    for (final file in dartFiles) {
      final src = file.readAsStringSync();
      expect(
        src.contains("package:flutter/"),
        isFalse,
        reason: 'Forbidden Flutter UI dependency in ${file.path}',
      );
    }
  });

  test('Golden Contract: deserializes shared golden JSON fixtures cleanly', () {
    final goldenRoot = '../../../contracts/golden';

    final toolCallRaw = File('$goldenRoot/agent_tool_call.json').readAsStringSync();
    final toolCall = ClientRealtimeFrame.fromJson(jsonDecode(toolCallRaw) as Map<String, dynamic>);
    expect(toolCall.channel, equals('agent'));
    expect(toolCall.item?.sourceKind, equals('desktop_local'));
    expect(toolCall.item?.name, equals('pc_batch_extract_docs'));

    final bridgeRaw = File('$goldenRoot/desktop_bridge_invoke.json').readAsStringSync();
    final bridge = DesktopBridgeFrame.fromJson(jsonDecode(bridgeRaw) as Map<String, dynamic>);
    expect(bridge.type, equals('tool.invoke'));
    expect(bridge.confirmTicketId, isNull);
    expect(bridge.timeoutMs, equals(120000));

    final eventRaw = File('$goldenRoot/proactive_event.json').readAsStringSync();
    final event = HubProactiveEventEnvelope.fromJson(jsonDecode(eventRaw) as Map<String, dynamic>);
    expect(event.specVersion, equals('1.0'));
    expect(event.deliveryHint, equals('agent_triage'));
    expect(event.subject.entityId, equals('P003'));

    final sseLine = 'data: ${jsonEncode(jsonDecode(toolCallRaw))}';
    final parsedSse = HubRestClient.parseSseLine(sseLine);
    expect(parsedSse, isNotNull);
    expect(parsedSse?.type, equals('response.output_item.added'));
    expect(HubRestClient.parseSseLine('data: [DONE]'), isNull);
  });
}
