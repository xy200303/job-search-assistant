import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../features/chat/chat_controller.dart';
import '../../l10n/app_localizations.dart';
import '../theme/shapes.dart';

class ComposerBar extends ConsumerStatefulWidget {
  const ComposerBar({super.key});

  @override
  ConsumerState<ComposerBar> createState() => _ComposerBarState();
}

class _ComposerBarState extends ConsumerState<ComposerBar> {
  final TextEditingController _controller = TextEditingController();

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  void _submit(String fallbackReply) {
    final text = _controller.text.trim();
    if (text.isEmpty) return;
    ref
        .read(chatControllerProvider.notifier)
        .sendUserMessage(text, fallbackReply: fallbackReply);
    _controller.clear();
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    return SafeArea(
      top: false,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(12, 8, 12, 12),
        child: Row(
          children: <Widget>[
            Expanded(
              child: TextField(
                controller: _controller,
                onSubmitted: (_) => _submit(l10n.offlineFallbackReply),
                decoration: InputDecoration(
                  hintText: l10n.composerHint,
                  border: const OutlineInputBorder(borderRadius: HubShapes.composerRadius),
                  contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
                ),
              ),
            ),
            const SizedBox(width: 8),
            IconButton.filled(
              onPressed: () => _submit(l10n.offlineFallbackReply),
              icon: const Icon(Icons.arrow_upward_rounded),
            ),
          ],
        ),
      ),
    );
  }
}
