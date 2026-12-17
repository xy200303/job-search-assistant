import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:hub_client/hub_client.dart';

const String _defaultBaseUrl = String.fromEnvironment(
  'HUB_API_BASE_URL',
  defaultValue: 'http://127.0.0.1:8080',
);

class AuthSession {
  const AuthSession({
    required this.baseUrl,
    required this.accessToken,
    required this.tenantId,
    required this.userName,
    required this.walletBalance,
    required this.locale,
  });

  final String baseUrl;
  final String? accessToken;
  final String? tenantId;
  final String userName;
  final String walletBalance;
  final Locale locale;

  bool get isAuthenticated =>
      accessToken != null &&
      accessToken!.isNotEmpty &&
      !accessToken!.startsWith('dev-');
}

final hubRestClientProvider = Provider<HubRestClient>((ref) {
  final baseUrl = ref.watch(authProvider.select((s) => s.baseUrl));
  return HubRestClient(baseUrl: baseUrl);
});

class AuthNotifier extends Notifier<AuthSession> {
  @override
  AuthSession build() {
    return const AuthSession(
      baseUrl: _defaultBaseUrl,
      accessToken: null,
      tenantId: null,
      userName: 'Guest',
      walletBalance: '0.00',
      locale: Locale('zh'),
    );
  }

  Future<bool> loginWithPassword(String phone, String password) async {
    try {
      final client = ref.read(hubRestClientProvider);
      final res = await client.loginPassword(phone: phone, password: password);
      state = AuthSession(
        baseUrl: state.baseUrl,
        accessToken: res.accessToken,
        tenantId: res.tenantId,
        userName: res.userName,
        walletBalance: res.walletBalance,
        locale: state.locale,
      );
      return true;
    } catch (_) {
      return false;
    }
  }

  void logout() {
    state = AuthSession(
      baseUrl: state.baseUrl,
      accessToken: null,
      tenantId: null,
      userName: 'Guest',
      walletBalance: '0.00',
      locale: state.locale,
    );
  }

  void setLocale(Locale locale) {
    state = AuthSession(
      baseUrl: state.baseUrl,
      accessToken: state.accessToken,
      tenantId: state.tenantId,
      userName: state.userName,
      walletBalance: state.walletBalance,
      locale: locale,
    );
  }
}

final authProvider = NotifierProvider<AuthNotifier, AuthSession>(AuthNotifier.new);
