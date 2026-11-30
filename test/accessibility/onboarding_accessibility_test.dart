import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:campus_navigation/app/l10n/generated/app_localizations.dart';
import 'package:campus_navigation/features/home/presentation/pages/onboarding_page.dart';
import 'package:campus_navigation/features/settings/presentation/controllers/settings_controller.dart';
import 'package:campus_navigation/shared/models/user_preferences.dart';

class _FakeSettingsController extends SettingsController {
  UserPreferences _prefs = const UserPreferences();
  bool completedCalled = false;

  @override
  Future<UserPreferences> build() async => _prefs;

  @override
  Future<String?> completeOnboarding() async {
    completedCalled = true;
    _prefs = _prefs.copyWith(hasCompletedOnboarding: true);
    state = AsyncData(_prefs);
    return null;
  }
}

Widget _app({
  required GoRouter router,
  required _FakeSettingsController controller,
}) {
  return ProviderScope(
    overrides: [settingsControllerProvider.overrideWith(() => controller)],
    child: MaterialApp.router(
      routerConfig: router,
      localizationsDelegates: AppLocalizations.localizationsDelegates,
      supportedLocales: AppLocalizations.supportedLocales,
    ),
  );
}

GoRouter _router() {
  return GoRouter(
    initialLocation: '/onboarding',
    routes: [
      GoRoute(
        path: '/onboarding',
        name: 'onboarding',
        builder: (_, _) => const OnboardingPage(),
      ),
      GoRoute(
        path: '/home',
        name: 'home',
        builder: (_, _) => const Scaffold(body: Text('home-page')),
      ),
    ],
  );
}

void main() {
  // Every onboarding slide, in light and dark mode, against Flutter's built-in
  // accessibility guidelines (labelled tap targets, 48/44 pt targets, contrast).
  for (final brightness in Brightness.values) {
    testWidgets(
      'onboarding slides meet accessibility guidelines (${brightness.name})',
      (tester) async {
        final handle = tester.ensureSemantics();
        tester.platformDispatcher.platformBrightnessTestValue = brightness;
        addTearDown(tester.platformDispatcher.clearPlatformBrightnessTestValue);
        tester.view.physicalSize = const Size(390, 844);
        tester.view.devicePixelRatio = 1.0;
        addTearDown(tester.view.reset);

        await tester.pumpWidget(
          _app(router: _router(), controller: _FakeSettingsController()),
        );
        await tester.pumpAndSettle();

        final pages = find.byType(PageView);
        for (var slide = 0; slide < 6; slide++) {
          await expectLater(tester, meetsGuideline(labeledTapTargetGuideline));
          await expectLater(tester, meetsGuideline(androidTapTargetGuideline));
          await expectLater(tester, meetsGuideline(iOSTapTargetGuideline));
          await expectLater(tester, meetsGuideline(textContrastGuideline));
          if (pages.evaluate().isEmpty) break;
          await tester.drag(pages, const Offset(-400, 0));
          await tester.pumpAndSettle();
          if (find.text('home-page').evaluate().isNotEmpty) break;
        }
        handle.dispose();
      },
    );
  }
}
