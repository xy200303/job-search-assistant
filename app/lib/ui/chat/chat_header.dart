import 'package:flutter/material.dart';
import '../../l10n/app_localizations.dart';

class ChatHeader extends StatelessWidget implements PreferredSizeWidget {
  const ChatHeader({super.key});

  @override
  Size get preferredSize => const Size.fromHeight(kToolbarHeight);

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    return AppBar(
      title: Text(l10n.appName),
      actions: <Widget>[
        Builder(
          builder: (innerCtx) => IconButton(
            icon: const Icon(Icons.tune_outlined),
            onPressed: () => Scaffold.of(innerCtx).openEndDrawer(),
          ),
        ),
      ],
    );
  }
}
