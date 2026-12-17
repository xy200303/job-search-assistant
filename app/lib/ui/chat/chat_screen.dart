import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:gpt_markdown/gpt_markdown.dart';
import '../../features/chat/chat_controller.dart';
import '../../l10n/app_localizations.dart';
import '../theme/shapes.dart';
import '../theme/typography.dart';
import 'composer_bar.dart';

class ChatScreen extends ConsumerWidget {
  const ChatScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final turns = ref.watch(chatControllerProvider);
    final l10n = AppLocalizations.of(context);
    final scheme = Theme.of(context).colorScheme;

    return Column(
      children: <Widget>[
        Expanded(
          child: turns.isEmpty
              ? Center(
                  child: Padding(
                    padding: const EdgeInsets.all(24),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: <Widget>[
                        Text(l10n.welcomeTitle, style: HubTypography.title),
                        const SizedBox(height: 8),
                        Text(
                          l10n.welcomeSubtitle,
                          textAlign: TextAlign.center,
                          style: HubTypography.body,
                        ),
                      ],
                    ),
                  ),
                )
              : ListView.builder(
                  reverse: true,
                  padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
                  itemCount: turns.length,
                  itemBuilder: (context, index) {
                    final turn = turns[index];
                    return RepaintBoundary(
                      child: Align(
                        alignment: turn.isUser ? Alignment.centerRight : Alignment.centerLeft,
                        child: Container(
                          margin: const EdgeInsets.symmetric(vertical: 6),
                          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                          decoration: BoxDecoration(
                            color: turn.isUser ? scheme.primaryContainer : scheme.surfaceContainerHighest,
                            borderRadius: HubShapes.cardRadius,
                          ),
                          child: GptMarkdown(turn.text),
                        ),
                      ),
                    );
                  },
                ),
        ),
        const ComposerBar(),
      ],
    );
  }
}
