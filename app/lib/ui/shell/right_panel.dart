import 'package:flutter/material.dart';
import '../../l10n/app_localizations.dart';

class ContextRightPanel extends StatelessWidget {
  const ContextRightPanel({super.key});

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    return Drawer(
      child: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Text(
            l10n.sessionContextTitle,
            style: Theme.of(context).textTheme.titleMedium,
          ),
        ),
      ),
    );
  }
}
