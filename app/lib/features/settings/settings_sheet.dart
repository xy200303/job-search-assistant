import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../l10n/app_localizations.dart';
import '../auth/auth_provider.dart';

class SettingsSheet extends ConsumerStatefulWidget {
  const SettingsSheet({super.key});

  @override
  ConsumerState<SettingsSheet> createState() => _SettingsSheetState();
}

class _SettingsSheetState extends ConsumerState<SettingsSheet> {
  final TextEditingController _phoneCtrl =
      TextEditingController(text: '13800000000');
  final TextEditingController _pwdCtrl =
      TextEditingController(text: 'Aether@2026');
  bool _submitting = false;

  @override
  void dispose() {
    _phoneCtrl.dispose();
    _pwdCtrl.dispose();
    super.dispose();
  }

  Future<void> _signIn() async {
    setState(() => _submitting = true);
    final ok = await ref
        .read(authProvider.notifier)
        .loginWithPassword(_phoneCtrl.text.trim(), _pwdCtrl.text);
    if (mounted) {
      setState(() => _submitting = false);
      if (ok) {
        Navigator.of(context).pop();
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final session = ref.watch(authProvider);

    return SafeArea(
      child: Padding(
        padding: EdgeInsets.fromLTRB(
          16,
          16,
          16,
          16 + MediaQuery.of(context).viewInsets.bottom,
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Text(l10n.settingsTitle, style: Theme.of(context).textTheme.titleMedium),
            const SizedBox(height: 12),
            ListTile(
              contentPadding: EdgeInsets.zero,
              title: Text(l10n.walletBalanceLabel),
              trailing: Text('¥${session.walletBalance}'),
            ),
            ListTile(
              contentPadding: EdgeInsets.zero,
              title: Text(l10n.switchLanguage),
              trailing: SegmentedButton<String>(
                segments: const <ButtonSegment<String>>[
                  ButtonSegment<String>(value: 'zh', label: Text('中文')),
                  ButtonSegment<String>(value: 'en', label: Text('EN')),
                ],
                selected: <String>{session.locale.languageCode},
                onSelectionChanged: (next) {
                  ref.read(authProvider.notifier).setLocale(Locale(next.first));
                },
              ),
            ),
            const Divider(),
            if (session.isAuthenticated)
              OutlinedButton(
                onPressed: () => ref.read(authProvider.notifier).logout(),
                child: Text('${l10n.logoutAction} (${session.userName})'),
              )
            else ...<Widget>[
              TextField(
                controller: _phoneCtrl,
                decoration: InputDecoration(labelText: l10n.phoneHint),
              ),
              const SizedBox(height: 8),
              TextField(
                controller: _pwdCtrl,
                obscureText: true,
                decoration: InputDecoration(labelText: l10n.passwordHint),
              ),
              const SizedBox(height: 12),
              FilledButton(
                onPressed: _submitting ? null : _signIn,
                child: Text(l10n.loginAction),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
