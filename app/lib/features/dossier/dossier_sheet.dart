import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../l10n/app_localizations.dart';
import '../auth/auth_provider.dart';

class DossierSheet extends ConsumerStatefulWidget {
  const DossierSheet({super.key});

  @override
  ConsumerState<DossierSheet> createState() => _DossierSheetState();
}

class _DossierSheetState extends ConsumerState<DossierSheet> {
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
      final rows = await ref.read(hubRestClientProvider).listDossiers(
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
            Text(l10n.dossierLibrary, style: Theme.of(context).textTheme.titleMedium),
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
                  leading: const Icon(Icons.description_outlined),
                  title: Text((it['file_name'] as String?) ?? ''),
                  subtitle: Text((it['project_name'] as String?) ?? ''),
                  trailing: Text((it['size_label'] as String?) ?? ''),
                ),
              ),
          ],
        ),
      ),
    );
  }
}
