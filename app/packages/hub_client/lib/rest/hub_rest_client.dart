import 'dart:async';
import 'dart:convert';
import 'package:dio/dio.dart';
import '../models/frames.dart';

class HubAuthResult {
  const HubAuthResult({
    required this.accessToken,
    required this.tenantId,
    required this.userName,
    required this.walletBalance,
  });

  final String accessToken;
  final String tenantId;
  final String userName;
  final String walletBalance;
}

class HubRestClient {
  HubRestClient({required String baseUrl})
      : _dio = Dio(
          BaseOptions(
            baseUrl: baseUrl,
            connectTimeout: const Duration(seconds: 10),
            receiveTimeout: const Duration(seconds: 60),
          ),
        );

  final Dio _dio;

  static ClientRealtimeFrame? parseSseLine(String rawLine) {
    final trimmed = rawLine.trim();
    if (!trimmed.startsWith('data:')) {
      return null;
    }
    final payload = trimmed.substring(5).trim();
    if (payload.isEmpty || payload == '[DONE]') {
      return null;
    }
    final decoded = jsonDecode(payload);
    if (decoded is! Map<String, dynamic>) {
      return null;
    }
    return ClientRealtimeFrame.fromJson(decoded);
  }

  Options _authOptions(String accessToken, String? tenantId) {
    return Options(
      headers: <String, String>{
        'Authorization': 'Bearer $accessToken',
        if (tenantId != null && tenantId.isNotEmpty) 'X-Tenant-Id': tenantId,
      },
    );
  }

  dynamic _unwrapEnvelope(Map<String, dynamic>? body) {
    if (body == null) {
      return null;
    }
    if (body['code'] == 0 && body.containsKey('data')) {
      return body['data'];
    }
    throw StateError((body['message'] as String?) ?? 'Hub request failed');
  }

  Future<Map<String, dynamic>> fetchClientVersion() async {
    final res = await _dio.get<Map<String, dynamic>>('/api/v1/system/client-version');
    final data = _unwrapEnvelope(res.data);
    if (data is Map<String, dynamic>) {
      return data;
    }
    return res.data ?? const <String, dynamic>{};
  }

  Future<HubAuthResult> loginPassword({
    required String phone,
    required String password,
  }) async {
    final res = await _dio.post<Map<String, dynamic>>(
      '/api/v1/auth/login',
      data: <String, dynamic>{
        'phone': phone,
        'password': password,
        'channel': 'app',
      },
    );
    final data = _unwrapEnvelope(res.data) as Map<String, dynamic>;
    final user = (data['user'] as Map<String, dynamic>?) ?? const <String, dynamic>{};
    final tenant = (data['tenant'] as Map<String, dynamic>?) ?? const <String, dynamic>{};
    return HubAuthResult(
      accessToken: (data['access_token'] as String?) ?? '',
      tenantId: (tenant['id'] as String?) ?? '',
      userName: (user['name'] as String?) ?? phone,
      walletBalance: (data['wallet_balance'] as String?) ?? '0.00',
    );
  }

  Future<List<Map<String, dynamic>>> listConnectors({
    required String accessToken,
    String? tenantId,
  }) async {
    final res = await _dio.get<Map<String, dynamic>>(
      '/api/v1/connectors',
      options: _authOptions(accessToken, tenantId),
    );
    final data = _unwrapEnvelope(res.data);
    if (data is List) {
      return data.whereType<Map<String, dynamic>>().toList(growable: false);
    }
    return const <Map<String, dynamic>>[];
  }

  Future<List<Map<String, dynamic>>> listAssistantChannels({
    required String accessToken,
    String? tenantId,
  }) async {
    final res = await _dio.get<Map<String, dynamic>>(
      '/api/v1/assistants/channels',
      options: _authOptions(accessToken, tenantId),
    );
    final data = _unwrapEnvelope(res.data);
    if (data is List) {
      return data.whereType<Map<String, dynamic>>().toList(growable: false);
    }
    return const <Map<String, dynamic>>[];
  }

  Future<List<Map<String, dynamic>>> listScheduledTasks({
    required String accessToken,
    String? tenantId,
  }) async {
    final res = await _dio.get<Map<String, dynamic>>(
      '/api/v1/scheduled-tasks',
      options: _authOptions(accessToken, tenantId),
    );
    final data = _unwrapEnvelope(res.data);
    if (data is List) {
      return data.whereType<Map<String, dynamic>>().toList(growable: false);
    }
    return const <Map<String, dynamic>>[];
  }

  Future<List<Map<String, dynamic>>> listDossiers({
    required String accessToken,
    String? tenantId,
  }) async {
    final res = await _dio.get<Map<String, dynamic>>(
      '/api/v1/dossier/files',
      options: _authOptions(accessToken, tenantId),
    );
    final data = _unwrapEnvelope(res.data);
    if (data is List) {
      return data.whereType<Map<String, dynamic>>().toList(growable: false);
    }
    return const <Map<String, dynamic>>[];
  }

  Stream<ClientRealtimeFrame> streamResponses({
    required String accessToken,
    required String input,
    String? sessionId,
    String? tenantId,
  }) async* {
    final res = await _dio.post<ResponseBody>(
      '/api/v1/responses',
      data: <String, dynamic>{
        'input': input,
        'client_kind': 'app',
        if (sessionId != null && sessionId.isNotEmpty) 'session_id': sessionId,
      },
      options: Options(
        responseType: ResponseType.stream,
        headers: <String, String>{
          'Accept': 'text/event-stream',
          'Authorization': 'Bearer $accessToken',
          if (tenantId != null && tenantId.isNotEmpty) 'X-Tenant-Id': tenantId,
        },
      ),
    );

    final body = res.data;
    if (body == null) {
      return;
    }

    final lines = body.stream
        .map<List<int>>((chunk) => chunk)
        .transform(utf8.decoder)
        .transform(const LineSplitter());

    await for (final line in lines) {
      final frame = parseSseLine(line);
      if (frame != null) {
        yield frame;
      }
    }
  }
}
