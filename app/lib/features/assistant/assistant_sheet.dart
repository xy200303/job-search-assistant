import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../l10n/app_localizations.dart';
import '../auth/auth_provider.dart';

class AssistantSheet extends ConsumerStatefulWidget {
  const AssistantSheet({super.key});

  @override
  ConsumerState<AssistantSheet> createState() => _AssistantSheetState();
}

class _AssistantSheetState extends ConsumerState<AssistantSheet> {
  List<Map<String, dynamic>> _items = const <Map<String, dynamic>>[];

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final session = ref.read(authProvider);
    if (!session.isAuthenticated) return;
    try {
      final rows = await ref.read(hubRestClientProvider).listAssistantChannels(
            accessToken: session.accessToken!,
            tenantId: session.tenantId,
          );
      if (mounted) {
        setState(() => _items = rows);
      }
    } catch (_) {}
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            Text(l10n.assistantWechat, style: Theme.of(context).textTheme.titleMedium),
            const SizedBox(height: 12),
            if (_items.isEmpty)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 16),
                child: Text(l10n.emptyListHint),
              )
            else
              ..._items.map(
                (it) => ListTile(
                  contentPadding: EdgeInsets.zero,
                  leading: const Icon(Icons.chat_bubble_outline),
                  title: Text((it['name'] as String?) ?? ''),
                  subtitle: Text((it['scope_label'] as String?) ?? ''),
                  trailing: Chip(
                    label: Text(
                      it['status'] == 'connected' ? l10n.connectedTag : l10n.pausedTag,
                    ),
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}
