import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../features/assistant/assistant_sheet.dart';
import '../../features/chat/chat_controller.dart';
import '../../features/connectors/connectors_sheet.dart';
import '../../features/dossier/dossier_sheet.dart';
import '../../features/scheduler/scheduler_sheet.dart';
import '../../features/settings/settings_sheet.dart';
import '../../l10n/app_localizations.dart';

class WorkspaceDrawer extends ConsumerWidget {
  const WorkspaceDrawer({super.key});

  void _openSheet(BuildContext context, Widget sheet) {
    final hostContext = Scaffold.maybeOf(context)?.context ?? context;
    Navigator.of(context).pop();
    showModalBottomSheet<void>(
      context: hostContext,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => sheet,
    );
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    return Drawer(
      child: SafeArea(
        child: ListView(
          padding: const EdgeInsets.symmetric(vertical: 8),
          children: <Widget>[
            ListTile(
              title: Text(
                l10n.appName,
                style: Theme.of(context).textTheme.titleMedium,
              ),
            ),
            const Divider(),
            ListTile(
              leading: const Icon(Icons.add_circle_outline),
              title: Text(l10n.newProject),
              onTap: () {
                ref.read(chatControllerProvider.notifier).resetConversation();
                Navigator.of(context).pop();
              },
            ),
            ListTile(
              leading: const Icon(Icons.chat_bubble_outline),
              title: Text(l10n.assistantWechat),
              onTap: () => _openSheet(context, const AssistantSheet()),
            ),
            ListTile(
              leading: const Icon(Icons.hub_outlined),
              title: Text(l10n.connectors),
              onTap: () => _openSheet(context, const ConnectorsSheet()),
            ),
            ListTile(
              leading: const Icon(Icons.schedule_outlined),
              title: Text(l10n.scheduledTasks),
              onTap: () => _openSheet(context, const SchedulerSheet()),
            ),
            ListTile(
              leading: const Icon(Icons.folder_open_outlined),
              title: Text(l10n.dossierLibrary),
              onTap: () => _openSheet(context, const DossierSheet()),
            ),
            const Divider(),
            ListTile(
              leading: const Icon(Icons.settings_outlined),
              title: Text(l10n.settingsTitle),
              onTap: () => _openSheet(context, const SettingsSheet()),
            ),
          ],
        ),
      ),
    );
  }
}
