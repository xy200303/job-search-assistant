import 'package:flutter/material.dart';
import '../chat/chat_header.dart';
import '../chat/chat_screen.dart';
import 'drawer.dart';
import 'right_panel.dart';

// HomeShell modeled after dsh-Go: single chat-first stage with left module drawer & right context drawer.
class HomeShell extends StatelessWidget {
  const HomeShell({super.key});

  @override
  Widget build(BuildContext context) {
    return const Scaffold(
      appBar: ChatHeader(),
      drawer: WorkspaceDrawer(),
      endDrawer: ContextRightPanel(),
      body: ChatScreen(),
    );
  }
}
