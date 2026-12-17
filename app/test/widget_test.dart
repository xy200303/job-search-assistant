import 'package:aether_pm_hub_app/app.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  testWidgets('HomeShell renders welcome stage cleanly', (tester) async {
    await tester.pumpWidget(const ProviderScope(child: AetherPmHubApp()));
    await tester.pumpAndSettle();
    expect(find.byType(AetherPmHubApp), findsOneWidget);
  });
}
